import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { attendancePercent, CIE_TESTS, cieScore, currentEnrollments, summarizeStudent } from "../lib/risk";
import { getThresholds } from "./config.service";
import { isPredictionFresh } from "./prediction-cache.service";

/**
 * Converts a student's dynamic course enrollments into a feature set
 * for the ML model. Now processes ALL current semester courses,
 * not just a fixed 6-slot subset.
 * 
 * For the XGBoost model (which expects a fixed 18-feature vector),
 * we compute aggregate averages across all courses and map them
 * to the 6 slots. The full per-course data is kept in _courseDetails
 * for the insight generator.
 */
export function buildMLFeatures(student: {
  name: string;
  currentSemester?: number;
  courseEnrollments: Array<{
    lecturesAttended: number;
    dutyLeavesGranted?: number;
    exemptedLectures?: number;
    cieMarks: number | null;
    cieAssessments: { marksObtained: number | null }[];
    offering: {
      semester?: number;
      lecturesConducted: number;
      course: { courseCode: string; name?: string };
    } | null;
  }>;
  externalAssessments?: Array<{
    logicalScore?: number | null;
    quantitativeScore?: number | null;
    verbalScore?: number | null;
    domainScore?: number | null;
  }>;
  activeBacklogs?: number;
  lmsEngagement?: Array<{ portalLoginsCount?: number }>;
}) {
  // Build course metadata from ALL current semester courses
  const courseDetails: Array<{ name: string; code: string; attendance: number; cie: number | null }> = [];

  const effectiveEnrollments = currentEnrollments(student.courseEnrollments, student.currentSemester);

  // Process ALL courses — no 6-course limit
  for (const enrollment of effectiveEnrollments) {
    courseDetails.push({
      name: enrollment.offering?.course?.name || enrollment.offering?.course?.courseCode || "Unknown",
      code: enrollment.offering?.course?.courseCode || "",
      attendance: attendancePercent(enrollment, enrollment.offering?.lecturesConducted),
      cie: cieScore(enrollment),
    });
  }

  // Compute aggregate averages across ALL courses
  const totalCourses = courseDetails.length || 1;
  const avgAttendance = Math.round(courseDetails.reduce((s, c) => s + c.attendance, 0) / totalCourses);
  // Left out until the first test is entered; the caller does not use the model in that case
  const scores = courseDetails.map((c) => c.cie).filter((cie) => cie !== null);
  const avgCie = scores.length ? Math.round(scores.reduce((s, c) => s + c, 0) / scores.length) : null;

  // Build the 18-feature vector for XGBoost compatibility
  // Distribute aggregate values across the 6 slots so the model
  // sees a representative picture of the student's performance
  const cieFeature = avgCie ?? 0;
  const features: Record<string, number> = {
    OS_Attendance: avgAttendance, OS_CIE: cieFeature,
    DBMS_Attendance: avgAttendance, DBMS_CIE: cieFeature,
    SE_Attendance: avgAttendance, SE_CIE: cieFeature,
    MDM_Attendance: avgAttendance, MDM_CIE: cieFeature,
    Entrepreneurship_Attendance: avgAttendance, Entrepreneurship_CIE: cieFeature,
    ICSR_Attendance: avgAttendance, ICSR_CIE: cieFeature,
    AMCAT_Logical: 0, AMCAT_Quant: 0, AMCAT_Verbal: 0, AMCAT_Domain: 0,
    Active_Backlogs: student.activeBacklogs || 0,
    Portal_Logins_Per_Month: 0,
  };

  // Map AMCAT scores from external assessments
  const amcat = student.externalAssessments?.[0];
  if (amcat) {
    features.AMCAT_Logical = amcat.logicalScore || 0;
    features.AMCAT_Quant = amcat.quantitativeScore || 0;
    features.AMCAT_Verbal = amcat.verbalScore || 0;
    features.AMCAT_Domain = amcat.domainScore || 0;
  }

  // LMS engagement
  const lms = student.lmsEngagement?.[0];
  if (lms?.portalLoginsCount != null) {
    features.Portal_Logins_Per_Month = lms.portalLoginsCount;
  }

  return {
    name: student.name,
    ...features,
    _courseDetails: courseDetails,
    _avgAttendance: avgAttendance,
    _avgCie: avgCie,
    _totalCourses: totalCourses,
  };
}

/**
 * Fallback local AI evaluation when Python ML service is unavailable.
 * Uses ALL course data (not just 6 slots) for accurate risk assessment.
 */
function generateRuleBasedInsight(student: any, features: any, officialLevel: string) {
  // Use the full course details computed from ALL current semester courses
  const courseDetails: Array<{ name: string; code: string; attendance: number; cie: number | null }> = features._courseDetails || [];
  const avgAtt = features._avgAttendance ?? 85;
  const avgCie: number | null = features._avgCie;
  const cieText = avgCie === null ? "no CIE marks entered yet" : `average CIE is ${avgCie}/100`;
  const totalCourses = features._totalCourses || courseDetails.length || 1;
  
  // Compute risk score from ACTUAL averages (all courses)
  let riskScore = 15; // base score
  if (avgAtt < 75) riskScore += (75 - avgAtt) * 2;
  if (avgCie !== null && avgCie < 60) riskScore += (60 - avgCie) * 1.5;
  if (features.Active_Backlogs > 0) riskScore += features.Active_Backlogs * 15;
  
  riskScore = Math.min(Math.max(Math.round(riskScore), 0), 100);
  
  let riskLevel = "SAFE";
  if (riskScore >= 70) riskLevel = "CRITICAL";
  else if (riskScore >= 40) riskLevel = "WARNING";

  // Never below the official rule
  if (severity(riskLevel) < severity(officialLevel)) {
    riskLevel = officialLevel;
    riskScore = officialLevel === "CRITICAL" ? 70 : 40;
  }

  // Count features used
  const featureCount = totalCourses * 2 + 4 + 2; // courses(att+cie) + AMCAT(4) + backlogs + LMS
  
  // Generate probabilities
  let probabilities: Record<string, number>;
  if (riskLevel === "CRITICAL") {
    probabilities = {
      CRITICAL: Math.min(riskScore, 95),
      WARNING: Math.round((100 - riskScore) * 0.7),
      SAFE: Math.round((100 - riskScore) * 0.3),
    };
  } else if (riskLevel === "WARNING") {
    probabilities = {
      CRITICAL: Math.round(riskScore * 0.3),
      WARNING: riskScore,
      SAFE: Math.round(100 - riskScore - riskScore * 0.3),
    };
  } else {
    probabilities = {
      CRITICAL: Math.max(riskScore - 10, 0),
      WARNING: Math.round(riskScore * 0.5),
      SAFE: Math.round(100 - riskScore),
    };
  }
  
  // Build data-driven insight using ALL course names and performance
  const studentName = student.user?.name || student.name || "Student";
  
  // Find weakest and strongest subjects from ALL courses
  const lowAttCourses = courseDetails.filter(c => c.attendance < 75);
  const lowCieCourses = courseDetails.filter(c => c.cie !== null && c.cie < 40);
  const strongCourses = courseDetails.filter(c => c.attendance >= 80 && c.cie !== null && c.cie >= 60);
  
  let insight = "";
  
  if (riskLevel === "CRITICAL") {
    insight = `${studentName} requires immediate attention (Risk Score: ${riskScore}%). `;
    insight += `Across ${totalCourses} courses: average attendance is ${avgAtt}%, ${cieText}. `;
    if (lowAttCourses.length > 0) {
      insight += `Attendance is below 75% in ${lowAttCourses.length} courses including ${lowAttCourses.slice(0, 3).map(c => `${c.name} (${c.attendance}%)`).join(", ")}. `;
    }
    if (lowCieCourses.length > 0) {
      insight += `CIE marks are critically low in ${lowCieCourses.length} courses including ${lowCieCourses.slice(0, 3).map(c => `${c.name} (${c.cie}/100)`).join(", ")}. `;
    }
    if (features.Active_Backlogs > 0) {
      insight += `Additionally, ${features.Active_Backlogs} active backlog(s) are compounding the risk. `;
    }
    insight += `Priority intervention required.`;
  } else if (riskLevel === "WARNING") {
    insight = `${studentName} shows early signs of academic stress (Risk Score: ${riskScore}%). `;
    insight += `Across ${totalCourses} courses: average attendance is ${avgAtt}%, ${cieText}. `;
    if (lowAttCourses.length > 0) {
      insight += `Attendance needs improvement in ${lowAttCourses.slice(0, 3).map(c => `${c.name} (${c.attendance}%)`).join(", ")}. `;
    }
    if (lowCieCourses.length > 0) {
      insight += `CIE marks are below expectations in ${lowCieCourses.slice(0, 3).map(c => `${c.name} (${c.cie}/100)`).join(", ")}. `;
    }
    if (strongCourses.length > 0) {
      insight += `Performing well in ${strongCourses[0].name} (${strongCourses[0].attendance}% att, ${strongCourses[0].cie} CIE). `;
    }
    insight += `A mentor check-in is recommended.`;
  } else {
    insight = `${studentName} is performing well with a low risk score of ${riskScore}%. `;
    insight += `Across ${totalCourses} courses: average attendance is ${avgAtt}%, ${cieText}. `;
    if (strongCourses.length > 0) {
      insight += `Strong in ${strongCourses.slice(0, 3).map(c => `${c.name} (${c.attendance}% att, ${c.cie} CIE)`).join("; ")}. `;
    }
    insight += `No immediate concerns — encourage continued consistency.`;
  }
  
  return { riskLevel, riskScore, insight, probabilities, model: "Rule-Based EWS", featureCount };
}

const STUDENT_INCLUDE = {
  user: { select: { id: true, name: true } },
  courseEnrollments: { include: { offering: { include: { course: true } }, cieAssessments: CIE_TESTS } },
  externalAssessments: true,
  lmsEngagement: true,
} as const;

const LEVELS = ["SAFE", "WARNING", "CRITICAL"];
const severity = (level: string) => LEVELS.indexOf(level.toUpperCase());

async function callModel(features: Record<string, unknown>, includeInsight: boolean) {
  const ML_URL = process.env.ML_SERVICE_URL || "http://localhost:5001";
  const res = await fetch(`${ML_URL}/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...features, includeInsight }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`ML API returned ${res.status}`);
  return (await res.json()) as any;
}

/**
 * Predicts one student's risk and saves it.
 *
 * The model may raise the official rule's level but never lower it. The Groq text service is
 * called only when withInsight is set and there is no saved text for this risk level, or on refresh.
 */
async function predictAndSave(s: any, options: { withInsight: boolean; refresh?: boolean }) {
  const official = summarizeStudent(s.courseEnrollments, s.currentSemester, await getThresholds());
  // The name stays on this server: the features may be passed on to Groq
  const { name: _name, ...features } = buildMLFeatures({ ...s, name: s.user.name });

  let result: any;
  let insight: string | null;
  let modelAvailable = true;
  try {
    if (official.marks === null) {
      // The model has no way to say "no marks yet" and would read them as zero
      result = generateRuleBasedInsight(s, features, official.status.toUpperCase());
    } else {
      result = await callModel(features, false);
    }
    if (official.marks === null) {
      insight = result.insight;
    } else if (severity(result.riskLevel) < severity(official.status)) {
      result = generateRuleBasedInsight(s, features, official.status.toUpperCase());
      insight = result.insight;
    } else {
      insight = s.mlRiskLevel === result.riskLevel && !options.refresh ? s.mlInsight : null;
      if (!insight && options.withInsight) insight = (await callModel(features, true)).insight;
    }
  } catch (err) {
    console.error("ML service unavailable, using the rule-based estimate:", (err as Error).message);
    modelAvailable = false;
    result = generateRuleBasedInsight(s, features, official.status.toUpperCase());
    insight = result.insight;
  }

  // Weighted combination of probabilities: higher = more at risk (0-100 scale)
  const riskScore = result.probabilities
    ? Math.round((result.probabilities.CRITICAL || 0) + (result.probabilities.WARNING || 0) * 0.4)
    : result.riskScore;

  const saved = {
    mlRiskLevel: result.riskLevel as string,
    mlRiskScore: riskScore as number,
    mlInsight: insight,
    // Left empty when the model could not be reached, so the next request tries again
    mlUpdatedAt: modelAvailable ? new Date() : null,
  };
  await prisma.studentProfile.update({ where: { id: s.id }, data: saved });

  return {
    riskLevel: saved.mlRiskLevel,
    riskScore: saved.mlRiskScore,
    insight: saved.mlInsight,
    updatedAt: saved.mlUpdatedAt,
    probabilities: result.probabilities || null,
    confidence: result.riskScore,
    modelVersion: result.model || "Rule-Based EWS",
    featureCount: result.featureCount || Object.keys(features).filter((k) => !k.startsWith("_")).length,
  };
}

/**
 * Updates the prediction of every student whose data changed since the last run.
 * Does not call Groq: the text is written when someone opens the student's page.
 */
export async function runBatchPrediction() {
  const all = await prisma.studentProfile.findMany({
    select: { id: true, mlRiskLevel: true, mlUpdatedAt: true },
  });
  const staleIds = all.filter((s) => !isPredictionFresh(s)).map((s) => s.id);
  const students = await prisma.studentProfile.findMany({
    where: { id: { in: staleIds } },
    include: STUDENT_INCLUDE,
  });

  let processed = 0;
  let errors = 0;

  for (const s of students) {
    try {
      await predictAndSave(s, { withInsight: false });
      processed++;
    } catch (err) {
      errors++;
      console.error(`Batch prediction failed for student ${s.id}:`, err);
    }
  }

  return { processed, errors, upToDate: all.length - staleIds.length, total: all.length };
}

async function loadStudent(studentUserId: string) {
  const s = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    include: STUDENT_INCLUDE,
  });
  if (!s) throw httpError(404, "Student profile not found");
  return s;
}

/**
 * The prediction shown on a student's pages. Uses the saved result, and recalculates only if
 * the student's data changed. Returns null instead of failing the whole page.
 */
export async function getPrediction(studentUserId: string) {
  try {
    const s = await loadStudent(studentUserId);
    if (!isPredictionFresh(s) || !s.mlInsight) return await predictAndSave(s, { withInsight: true });
    return {
      riskLevel: s.mlRiskLevel,
      riskScore: s.mlRiskScore,
      insight: s.mlInsight,
      updatedAt: s.mlUpdatedAt,
      probabilities: null,
      confidence: null,
      modelVersion: "Saved result",
      featureCount: null,
    };
  } catch (err) {
    console.error("Failed to load the prediction:", err);
    return null;
  }
}

/** Recalculates one student on request ("Recalculate AI Risk"), including new text. */
export async function runSingleStudentPrediction(studentUserId: string) {
  const s = await loadStudent(studentUserId);
  return { success: true, ...(await predictAndSave(s, { withInsight: true, refresh: true })) };
}

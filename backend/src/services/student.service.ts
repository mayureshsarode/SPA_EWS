import prisma from "../config/prisma";
import { redactPersonal } from "../lib/redact";
import { attendancePercent, CIE_TESTS, cieScore, summarizeStudent } from "../lib/risk";
import { getThresholds } from "./config.service";
import { getPrediction } from "./ml.service";
import { markPredictionsStale } from "./prediction-cache.service";

/**
 * Returns dashboard data for a specific student.
 * AI insights come from the saved prediction, which is recalculated only when the data changed.
 */
export async function getStudentDashboard(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      department: true,
      studentProfile: {
        include: {
          mentor: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
          courseEnrollments: {
            include: {
              cieAssessments: CIE_TESTS,
              offering: {
                include: {
                  course: true,
                  faculty: {
                    include: { user: { select: { id: true, name: true } } },
                  },
                },
              },
            },
          },
          academicHistory: true,
          externalAssessments: true,
        },
      },
    },
  });

  if (!user || !user.studentProfile) {
    throw Object.assign(new Error("Student not found"), { statusCode: 404 });
  }

  const profile = user.studentProfile;

  const prediction = await getPrediction(userId);

  // Fetch Class Teacher (Division Coordinator)
  const coordinator = await prisma.divisionCoordinator.findFirst({
    where: {
      departmentCode: profile.coreBranchCode,
      semester: profile.currentSemester,
      division: profile.division
    },
    include: {
      faculty: { include: { user: { select: { id: true, name: true, email: true } } } }
    }
  });

  // Filter enactments to ONLY show the current active semester
  const enrollments = (profile.courseEnrollments || []).filter(
    (e) => e.offering?.semester === profile.currentSemester
  );

  // Build per-subject stats
  const subjects = enrollments.map((e) => {
    const conducted = e.offering?.lecturesConducted || 1;
    return {
      code: e.offering?.course?.courseCode,
      name: e.offering?.course?.name,
      attendance: attendancePercent(e, e.offering?.lecturesConducted),
      cieMarks: cieScore(e),
      lecturesAttended: e.lecturesAttended,
      lecturesConducted: conducted,
      dutyLeaves: e.dutyLeavesGranted,
      exempted: e.exemptedLectures,
      faculty: e.offering?.faculty?.user?.name,
      facultyId: e.offering?.faculty?.userId,
    };
  });

  const summary = summarizeStudent(profile.courseEnrollments, profile.currentSemester, await getThresholds());

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    department: user.department.name,
    departmentCode: user.department.code,
    semester: profile.currentSemester,
    division: profile.division,
    prnNumber: profile.prnNumber,
    admissionType: profile.admissionType,
    activeBacklogs: profile.activeBacklogs,
    attendance: summary.attendance,
    internalMarks: summary.marks,
    status: summary.status,
    subjects,
    mentor: profile.mentor
      ? { id: profile.mentor.userId, name: profile.mentor.user.name, email: profile.mentor.user.email }
      : null,
    classTeacher: coordinator
      ? { id: coordinator.faculty.userId, name: coordinator.faculty.user.name, email: coordinator.faculty.user.email }
      : null,
    academicHistory: profile.academicHistory,
    externalAssessments: profile.externalAssessments,
    mlRiskLevel: prediction?.riskLevel ?? null,
    mlRiskScore: prediction?.riskScore ?? null,
    mlInsight: prediction?.insight ?? null,
    mlUpdatedAt: prediction?.updatedAt ?? null,
    mlProbabilities: prediction?.probabilities ?? null,
    mlConfidence: prediction?.confidence ?? null,
    mlModelVersion: prediction?.modelVersion ?? null,
    mlFeatureCount: prediction?.featureCount ?? null,
  };
}

/**
 * Returns the list of faculty teaching a student's courses.
 */
export async function getStudentFaculty(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      studentProfile: {
        include: {
          courseEnrollments: {
            include: {
              cieAssessments: CIE_TESTS,
              offering: {
                include: {
                  course: true,
                  faculty: {
                    include: {
                      user: { select: { id: true, name: true, email: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user?.studentProfile) {
    throw Object.assign(new Error("Student not found"), { statusCode: 404 });
  }

  const facultyMap = new Map<string, any>();
  const currentSemester = user.studentProfile.currentSemester;

  for (const e of user.studentProfile.courseEnrollments) {
    if (e.offering?.semester !== currentSemester) continue;

    const f = e.offering?.faculty;
    if (f && !facultyMap.has(f.id)) {
      facultyMap.set(f.id, {
        id: f.userId,
        name: f.user.name,
        email: f.user.email,
        designation: f.designation,
        course: e.offering?.course?.name,
        courseCode: e.offering?.course?.courseCode,
      });
    }
  }

  return Array.from(facultyMap.values());
}

/**
 * Returns external assessments for a student.
 */
export async function getAssessments(userId: string) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    include: { externalAssessments: { orderBy: { dateTaken: "desc" } } },
  });

  if (!profile) throw Object.assign(new Error("Student profile not found"), { statusCode: 404 });

  return profile.externalAssessments;
}

/**
 * Processes an uploaded AMCAT/SHL PDF assessment report.
 * 1. Extracts text from the PDF
 * 2. Sends to Groq LLM to parse structured scores
 * 3. Generates detailed career insights
 * 4. Saves to ExternalAssessment table
 */
export async function uploadAssessment(userId: string, pdfBuffer: Buffer) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    include: { user: { select: { name: true } } },
  });

  if (!profile) throw Object.assign(new Error("Student profile not found"), { statusCode: 404 });

  // Step 1: Extract text from PDF using pdf-parse v2 class API
  const { PDFParse } = require("pdf-parse");
  let pdfText: string;
  try {
    const parser = new PDFParse({ data: pdfBuffer, verbosity: 0 });
    await parser.load();
    const result = await parser.getText();
    pdfText = result.text || (typeof result === 'string' ? result : String(result));
    parser.destroy();
  } catch (err: any) {
    throw Object.assign(new Error("Failed to parse PDF: " + err.message), { statusCode: 400 });
  }

  if (!pdfText || pdfText.trim().length < 50) {
    throw Object.assign(new Error("PDF appears to be empty or unreadable"), { statusCode: 400 });
  }

  // Nothing that identifies the student leaves the college
  const anonymousText = redactPersonal(pdfText, { name: profile.user.name, prn: profile.prnNumber });

  // Step 2: Extract scores using Groq LLM
  const Groq = require("groq-sdk");
  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) {
    throw Object.assign(new Error("GROQ_API_KEY not configured"), { statusCode: 500 });
  }

  const groq = new Groq({ apiKey: groqApiKey });

  // Score extraction prompt — designed for AMCAT/SHL reports
  const extractionPrompt = `You are an expert PDF data extractor for AMCAT/SHL assessment reports.

Extract the following scores from this assessment report text. All scores are on a 0-100 scale.

IMPORTANT MAPPING RULES:
- "Logical Ability" or "Logical Reasoning" → logicalScore
- "Quantitative Ability" or "Quantitative Aptitude" → quantitativeScore  
- "English Comprehension" or "Verbal Ability" or "Communication" → verbalScore
- "C++ Programming" or "Java Programming" or "Python Programming" or "Automata" or any technical/domain test → domainScore (use the highest if multiple)
- "Critical Reasoning" → criticalReasoningScore
- "Managerial In-basket Simulation" → managerialScore
- For overallPercentile: compute the average of all main module scores

Also extract the vendor name (e.g. "AMCAT", "SHL", "TCS NQT", "CoCubes").

Also extract any subsection breakdowns you can find (e.g. "Inductive Reasoning: 53/100", "Deductive Reasoning: 56/100").

Return ONLY valid JSON in this exact format (no markdown, no backticks):
{"vendorName":"AMCAT","logicalScore":54,"quantitativeScore":74,"verbalScore":60,"domainScore":75,"criticalReasoningScore":58,"managerialScore":55,"overallPercentile":62,"subsections":{"Inductive Reasoning":53,"Deductive Reasoning":56,"Number Theory":74,"Grammar":60,"Vocabulary":59,"Comprehension":61,"Programming Practices":100,"Functional Correctness":100,"Effective Communication":14,"Planning and Scheduling":53,"Process Adherance":78,"Prioritization":71,"Work Allocation":58}}

Here is the extracted PDF text:
---
${anonymousText.substring(0, 6000)}
---`;

  let extractedScores: any;
  try {
    const extractResp = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: extractionPrompt }],
      max_tokens: 500,
      temperature: 0.1,
    });
    const rawResponse = extractResp.choices[0].message.content.trim();
    // Try to extract JSON from the response
    const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found in LLM response");
    extractedScores = JSON.parse(jsonMatch[0]);
  } catch (err: any) {
    console.error("Score extraction failed:", err.message);
    // Fallback: try regex extraction from PDF text directly
    extractedScores = extractScoresFromText(pdfText);
  }

  // Step 3: Generate detailed career insights
  const insightPrompt = `You are a career counselor for an engineering student.

Assessment Scores (0-100 scale):
- Logical Ability: ${extractedScores.logicalScore || 'N/A'}
- Quantitative Ability: ${extractedScores.quantitativeScore || 'N/A'}
- Verbal/English: ${extractedScores.verbalScore || 'N/A'}
- Domain/Technical (Programming): ${extractedScores.domainScore || 'N/A'}
- Critical Reasoning: ${extractedScores.criticalReasoningScore || 'N/A'}
- Managerial Skills: ${extractedScores.managerialScore || 'N/A'}
- Overall Percentile: ${extractedScores.overallPercentile || 'N/A'}%

${extractedScores.subsections ? 'Subsection details: ' + JSON.stringify(extractedScores.subsections) : ''}

Generate a detailed, actionable career analysis. Return ONLY valid JSON (no markdown):
{"strengths":["strength1","strength2","strength3"],"weaknesses":["weakness1","weakness2","weakness3"],"recommendation":"2-3 sentence career recommendation based on scores","tips":["actionable tip 1","actionable tip 2","actionable tip 3"],"careerPaths":["suitable career 1","suitable career 2"],"placementReadiness":"HIGH/MEDIUM/LOW with 1 sentence explanation"}`;

  let insights: any = null;
  try {
    const insightResp = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: insightPrompt }],
      max_tokens: 600,
      temperature: 0.3,
    });
    const rawInsight = insightResp.choices[0].message.content.trim();
    const insightJson = rawInsight.match(/\{[\s\S]*\}/);
    if (insightJson) {
      insights = JSON.parse(insightJson[0]);
    }
  } catch (err: any) {
    console.error("Insight generation failed:", err.message);
    // Generate basic rule-based insights as fallback
    insights = generateFallbackInsights(extractedScores, profile.user.name);
  }

  // Step 4: Save to database
  const assessment = await prisma.externalAssessment.create({
    data: {
      studentId: profile.id,
      vendorName: extractedScores.vendorName || "AMCAT",
      dateTaken: new Date(),
      logicalScore: extractedScores.logicalScore || 0,
      quantitativeScore: extractedScores.quantitativeScore || 0,
      verbalScore: extractedScores.verbalScore || 0,
      domainScore: extractedScores.domainScore || 0,
      overallPercentile: extractedScores.overallPercentile || 0,
      parsedAnalysisPayload: {
        ...insights,
        subsections: extractedScores.subsections || {},
        criticalReasoningScore: extractedScores.criticalReasoningScore,
        managerialScore: extractedScores.managerialScore,
        rawScores: {
          logical: extractedScores.logicalScore,
          quantitative: extractedScores.quantitativeScore,
          verbal: extractedScores.verbalScore,
          domain: extractedScores.domainScore,
        },
      },
    },
  });

  await markPredictionsStale({ id: profile.id });

  return assessment;
}

/**
 * Regex-based fallback: extract scores directly from PDF text
 * when the LLM fails to parse correctly.
 */
function extractScoresFromText(text: string): any {
  const scores: any = { vendorName: "AMCAT", subsections: {} };

  // Main module patterns
  const patterns: Array<{ key: string; regex: RegExp }> = [
    { key: "logicalScore", regex: /Logical\s*(?:Ability|Reasoning)\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
    { key: "quantitativeScore", regex: /Quantitative\s*(?:Ability|Aptitude)\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
    { key: "verbalScore", regex: /English\s*Comprehension\s*(?:CEFR:\s*\w+)?\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
    { key: "domainScore", regex: /(?:C\+\+|Java|Python)\s*Programming\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
    { key: "criticalReasoningScore", regex: /Critical\s*Reasoning\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
    { key: "managerialScore", regex: /Managerial\s*In-basket\s*(?:Simulation)?\s*[\n\r]*\s*(\d+)\s*\/?\s*100/i },
  ];

  for (const p of patterns) {
    const match = text.match(p.regex);
    if (match) scores[p.key] = parseFloat(match[1]);
  }

  // Subsection patterns
  const subPatterns = [
    "Inductive Reasoning", "Deductive Reasoning", "Number Theory",
    "Basic Numbers", "Applied Mathematics", "Vocabulary", "Grammar",
    "Comprehension", "Programming Practices", "Functional Correctness",
    "Effective Communication", "Planning and Scheduling", "Process Adherance",
    "Prioritization", "Work Allocation", "OOPS Concepts",
    "Fundamentals of C\\+\\+", "File and Exception Handling",
  ];

  for (const sub of subPatterns) {
    const regex = new RegExp(`${sub}\\s*[\\n\\r]*\\s*(\\d+)\\s*\\/?\\s*100`, "i");
    const match = text.match(regex);
    if (match) scores.subsections[sub.replace("\\+", "+")] = parseFloat(match[1]);
  }

  // Calculate overall percentile as average of main scores
  const mainScores = [scores.logicalScore, scores.quantitativeScore, scores.verbalScore, scores.domainScore, scores.criticalReasoningScore, scores.managerialScore].filter(Boolean);
  scores.overallPercentile = mainScores.length > 0
    ? Math.round(mainScores.reduce((a: number, b: number) => a + b, 0) / mainScores.length)
    : 0;

  // Detect vendor
  if (text.includes("SHL")) scores.vendorName = "AMCAT (SHL)";
  else if (text.includes("TCS")) scores.vendorName = "TCS NQT";
  else if (text.includes("CoCubes")) scores.vendorName = "CoCubes";

  return scores;
}

/**
 * Rule-based fallback insights when Groq LLM is unavailable.
 */
function generateFallbackInsights(scores: any, studentName: string) {
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  if (scores.domainScore >= 70) strengths.push(`Strong programming/domain skills (${scores.domainScore}/100)`);
  if (scores.quantitativeScore >= 70) strengths.push(`Good quantitative aptitude (${scores.quantitativeScore}/100)`);
  if (scores.logicalScore >= 70) strengths.push(`Strong logical reasoning (${scores.logicalScore}/100)`);
  if (scores.verbalScore >= 70) strengths.push(`Good verbal/communication skills (${scores.verbalScore}/100)`);

  if (scores.logicalScore < 50) weaknesses.push(`Logical reasoning needs improvement (${scores.logicalScore}/100)`);
  if (scores.quantitativeScore < 50) weaknesses.push(`Quantitative skills below average (${scores.quantitativeScore}/100)`);
  if (scores.verbalScore < 50) weaknesses.push(`English comprehension needs work (${scores.verbalScore}/100)`);
  if (scores.managerialScore && scores.managerialScore < 50) weaknesses.push(`Managerial simulation score is low (${scores.managerialScore}/100)`);

  if (strengths.length === 0) strengths.push("Shows potential across multiple areas");
  if (weaknesses.length === 0) weaknesses.push("Continue building on current strengths");

  const avg = scores.overallPercentile || 0;
  const readiness = avg >= 70 ? "HIGH" : avg >= 50 ? "MEDIUM" : "LOW";

  return {
    strengths,
    weaknesses,
    recommendation: `${studentName} shows a ${readiness.toLowerCase()} level of placement readiness based on the assessment scores. ${avg >= 60 ? "Focus on strengthening weaker areas to improve overall competitiveness." : "Structured aptitude preparation is strongly recommended before placement season."}`,
    tips: [
      "Practice logical reasoning puzzles daily on platforms like IndiaBix or PrepInsta",
      "Solve quantitative problems from R.S. Aggarwal for campus recruitment preparation",
      "Read English articles and practice comprehension on platforms like GradeUp",
    ],
    placementReadiness: `${readiness} — Overall percentile is ${avg}%`,
  };
}

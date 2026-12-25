import prisma from "../config/prisma";
import { attendancePercent, CIE_TESTS, cieScore, riskStatus, summarizeStudent } from "../lib/risk";
import { ACTIVE_STUDENT, currentOfferings } from "./access.service";
import { getThresholds } from "./config.service";
import { getPrediction } from "./ml.service";
import { CURRENT_RECORD, currentSummary } from "./semester-record.service";

// What the lists need about each student: the saved overall figures, not every course
const STUDENT_ROW = {
  id: true,
  userId: true,
  prnNumber: true,
  division: true,
  currentSemester: true,
  user: { select: { name: true, email: true } },
  semesterRecords: CURRENT_RECORD,
} as const;

/**
 * Returns dashboard data for a faculty member.
 */
export async function getFacultyDashboard(userId: string) {
  const [running, thresholds] = await Promise.all([currentOfferings(userId), getThresholds()]);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      department: true,
      facultyProfile: {
        include: {
          courseOfferings: {
            where: running,
            include: {
              course: true,
              enrollments: {
                where: { student: ACTIVE_STUDENT },
                select: {
                  studentId: true, lecturesAttended: true, dutyLeavesGranted: true, exemptedLectures: true,
                  cieMarks: true, cieAssessments: CIE_TESTS,
                },
              },
            },
          },
          classCoordinatorFor: true,
          mentoredStudents: { where: ACTIVE_STUDENT, select: STUDENT_ROW },
        },
      },
    },
  });

  if (!user || !user.facultyProfile) {
    throw Object.assign(new Error("Faculty not found"), { statusCode: 404 });
  }

  const profile = user.facultyProfile;
  const row = (s: (typeof profile.mentoredStudents)[number]) => {
    const summary = currentSummary(s.semesterRecords, thresholds);
    return {
      id: s.userId,
      profileId: s.id,
      prn: s.prnNumber,
      name: s.user.name,
      email: s.user.email,
      attendance: summary.attendance,
      internalMarks: summary.marks,
      status: summary.status,
      lowIn: summary.lowIn,
      division: s.division,
      semester: s.currentSemester,
    };
  };

  // Build course list
  const courses = profile.courseOfferings.map((o) => {
    const counts = { safe: 0, warning: 0, critical: 0 };
    for (const e of o.enrollments) {
      const attPct = attendancePercent(e, o.lecturesConducted);
      counts[riskStatus(attPct, cieScore(e), thresholds)]++;
    }
    return {
      id: o.id,
      courseCode: o.course.courseCode,
      courseName: o.course.name,
      academicYear: o.academicYear,
      semester: o.semester,
      division: o.divisionTarget,
      lecturesConducted: o.lecturesConducted,
      enrolledStudents: o.enrollments.length,
      totalStudents: o.enrollments.length,
      safeStudents: counts.safe,
      warningStudents: counts.warning,
      criticalStudents: counts.critical,
    };
  });

  // The students of the courses taught and of the coordinated divisions, each once
  const taughtIds = [...new Set(profile.courseOfferings.flatMap((o) => o.enrollments.map((e) => e.studentId)))];
  const [taught, coordinated] = await Promise.all([
    prisma.studentProfile.findMany({ where: { id: { in: taughtIds } }, select: STUDENT_ROW }),
    profile.classCoordinatorFor.length === 0 ? [] : prisma.studentProfile.findMany({
      where: {
        OR: profile.classCoordinatorFor.map((c) => ({
          user: { department: { code: c.departmentCode }, deactivatedAt: null },
          currentSemester: c.semester,
          division: c.division,
        })),
      },
      select: STUDENT_ROW,
    }),
  ]);
  const coordinatedIds = new Set(coordinated.map((s) => s.id));
  const unique = new Map([...taught, ...coordinated].map((s) => [s.id, s]));
  const students = [...unique.values()].map((s) => ({
    ...row(s),
    ...(coordinatedIds.has(s.id) && { isCoordinated: true }),
  }));

  // Compute stats
  const safeCount = students.filter((s) => s.status === "safe").length;
  const warningCount = students.filter((s) => s.status === "warning").length;
  const criticalCount = students.filter((s) => s.status === "critical").length;

  const mentees = profile.mentoredStudents.map(row);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    department: (user as any).department || { name: "Unknown" },
    designation: profile.designation,
    adminRole: profile.adminRole,
    isClassCoordinator: profile.classCoordinatorFor.length > 0,
    coordinatorFor: profile.classCoordinatorFor,
    courses,
    students,
    mentees,
    stats: {
      totalStudents: students.length,
      safe: safeCount,
      warning: warningCount,
      critical: criticalCount,
      totalMentees: mentees.length,
    },
  };
}

/**
 * A student as staff see them. Without full access: attendance and marks, no personal details,
 * history or prediction.
 */
export async function getStudentProfileForFaculty(studentUserId: string, fullAccess: boolean) {
  const user = await prisma.user.findUnique({
    where: { id: studentUserId },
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
          lmsEngagement: true,
        },
      },
    },
  });

  if (!user || !user.studentProfile) {
    throw Object.assign(new Error("Student not found"), { statusCode: 404 });
  }

  const profile = user.studentProfile;
  // Filter to CURRENT SEMESTER enrollments only (not past semesters like FY/3rd sem)
  const enrollments = (profile.courseEnrollments || []).filter(
    (e) => e.offering?.semester === profile.currentSemester
  );

  const subjects = enrollments.map((e) => {
    const conducted = e.offering?.lecturesConducted || 1;
    return {
      code: e.offering?.course?.courseCode,
      name: e.offering?.course?.name,
      attendance: attendancePercent(e, e.offering?.lecturesConducted),
      cieMarks: cieScore(e),
      lecturesAttended: e.lecturesAttended,
      lecturesConducted: conducted,
      faculty: e.offering?.faculty?.user?.name,
    };
  });

  const summary = summarizeStudent(profile.courseEnrollments, profile.currentSemester, await getThresholds());

  const basic = {
    fullAccess,
    id: user.id,
    name: user.name,
    email: user.email,
    department: (user as any).department?.name || "Unknown",
    semester: profile.currentSemester,
    division: profile.division,
    prnNumber: profile.prnNumber,
    attendance: summary.attendance,
    internalMarks: summary.marks,
    status: summary.status,
    subjects,
    mentor: profile.mentor
      ? { id: profile.mentor.userId, name: profile.mentor.user.name, email: profile.mentor.user.email }
      : null,
  };
  if (!fullAccess) return basic;

  const prediction = await getPrediction(studentUserId);
  return {
    ...basic,
    admissionType: profile.admissionType,
    activeBacklogs: profile.activeBacklogs,
    isHosteler: profile.isHosteler,
    commuteHours: profile.commuteHours,
    financialStressFlag: profile.financialStressFlag,
    academicHistory: profile.academicHistory,
    externalAssessments: profile.externalAssessments,
    lmsEngagement: profile.lmsEngagement,
    // ML Prediction data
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
 * Returns subject-level aggregates for the divisions this faculty coordinates.
 */
export async function getClassCoordinatorStats(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      facultyProfile: {
        include: {
          classCoordinatorFor: true,
        },
      },
    },
  });

  if (!user || !user.facultyProfile) {
    throw Object.assign(new Error("Faculty profile not found"), { statusCode: 404 });
  }

  const coordinatorRoles = user.facultyProfile.classCoordinatorFor;
  if (coordinatorRoles.length === 0) {
    return [];
  }

  const thresholds = await getThresholds();
  const result = [];
  for (const role of coordinatorRoles) {
    // Offerings are often shared by several divisions (divisionTarget "ALL"), so select by
    // the students enrolled and aggregate only the students of this division
    const inDivision = {
      student: {
        division: role.division,
        currentSemester: role.semester,
        user: { department: { code: role.departmentCode }, deactivatedAt: null },
      },
    };
    const offerings = await prisma.courseOffering.findMany({
      where: { semester: role.semester, enrollments: { some: inDivision } },
      include: {
        course: true,
        faculty: { include: { user: { select: { name: true } } } },
        enrollments: { where: inDivision, include: { cieAssessments: CIE_TESTS } },
      },
    });

    for (const off of offerings) {
      if (off.enrollments.length === 0) continue;

      let totalAtt = 0, totalMarks = 0, marked = 0;
      const counts = { safe: 0, warning: 0, critical: 0 };

      for (const e of off.enrollments) {
        const pct = attendancePercent(e, off.lecturesConducted);
        const marks = cieScore(e);
        totalAtt += pct;
        if (marks !== null) {
          totalMarks += marks;
          marked++;
        }

        counts[riskStatus(pct, marks, thresholds)]++;
      }

      result.push({
        id: off.id,
        courseCode: off.course.courseCode,
        courseName: off.course.name,
        semester: role.semester,
        division: role.division,
        faculty: off.faculty?.user?.name || "Unknown",
        avgAttendance: Math.round(totalAtt / off.enrollments.length),
        avgMarks: marked > 0 ? Math.round(totalMarks / marked) : null,
        totalStudents: off.enrollments.length,
        criticalCount: counts.critical,
        warningCount: counts.warning,
      });
    }
  }

  return result;
}

export async function updateFacultyProfile(userId: string, data: { name?: string; designation?: string; notificationPrefs?: Record<string, boolean> }) {
  const updates: Promise<any>[] = [];

  const userUpdate: any = {};
  if (data.name) userUpdate.name = data.name;
  if (data.notificationPrefs) userUpdate.notificationPrefs = data.notificationPrefs;
  
  if (Object.keys(userUpdate).length > 0) {
    updates.push(prisma.user.update({ where: { id: userId }, data: userUpdate }));
  }
  if (data.designation) {
    updates.push(prisma.facultyProfile.update({ where: { userId }, data: { designation: data.designation } }));
  }

  await Promise.all(updates);
  return { message: "Profile updated successfully" };
}

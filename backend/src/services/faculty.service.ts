import prisma from "../config/prisma";
import { attendancePercent, CIE_TESTS, cieScore, riskStatus, summarizeStudent } from "../lib/risk";
import { getThresholds } from "./config.service";
import { getPrediction } from "./ml.service";

/**
 * Returns dashboard data for a faculty member.
 */
export async function getFacultyDashboard(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      department: true,
      facultyProfile: {
        include: {
          courseOfferings: {
            include: {
              course: true,
              enrollments: {
                include: {
                  cieAssessments: CIE_TESTS,
                  student: {
                    include: { user: { select: { id: true, name: true, email: true } } },
                  },
                },
              },
            },
          },
          classCoordinatorFor: true,
          mentoredStudents: {
            include: {
              user: { select: { id: true, name: true, email: true } },
              courseEnrollments: {
                include: {
                  cieAssessments: CIE_TESTS,
                  offering: { include: { course: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user || !user.facultyProfile) {
    throw Object.assign(new Error("Faculty not found"), { statusCode: 404 });
  }

  const profile = user.facultyProfile;
  const thresholds = await getThresholds();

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

  // Collect all unique students from course offerings and coordinated divisions
  const studentMap = new Map<string, any>();
  
  // Load every course of these students, so the status shown is the student's overall one
  const taughtIds = [...new Set(profile.courseOfferings.flatMap((o) => o.enrollments.map((e) => e.studentId)))];
  const allEnrollments = await prisma.courseEnrollment.findMany({
    where: { studentId: { in: taughtIds } },
    include: { offering: true, cieAssessments: CIE_TESTS },
  });
  const byStudent = new Map<string, typeof allEnrollments>();
  for (const e of allEnrollments) {
    const list = byStudent.get(e.studentId);
    if (list) list.push(e);
    else byStudent.set(e.studentId, [e]);
  }

  // 1. Students from courses taught
  for (const offering of profile.courseOfferings) {
    for (const enrollment of offering.enrollments) {
      const s = enrollment.student;
      if (!studentMap.has(s.id)) {
        const summary = summarizeStudent(byStudent.get(s.id) || [], s.currentSemester, thresholds);
        studentMap.set(s.id, {
          id: s.userId,
          profileId: s.id,
          name: s.user.name,
          email: s.user.email,
          attendance: summary.attendance,
          internalMarks: summary.marks,
          status: summary.status,
          division: s.division,
          semester: s.currentSemester,
        });
      }
    }
  }

  // 2. Students from coordinated divisions
  for (const role of profile.classCoordinatorFor) {
    const divStudents = await prisma.studentProfile.findMany({
      where: {
        user: { department: { code: role.departmentCode } },
        currentSemester: role.semester,
        division: role.division
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        courseEnrollments: {
          include: { offering: true, cieAssessments: CIE_TESTS }
        }
      }
    });

    for (const s of divStudents) {
      if (!studentMap.has(s.id)) {
        const summary = summarizeStudent(s.courseEnrollments, s.currentSemester, thresholds);
        studentMap.set(s.id, {
          id: s.userId,
          profileId: s.id,
          name: s.user.name,
          email: s.user.email,
          attendance: summary.attendance,
          internalMarks: summary.marks,
          status: summary.status,
          division: s.division,
          semester: s.currentSemester,
          isCoordinated: true
        });
      } else {
        studentMap.get(s.id).isCoordinated = true;
      }
    }
  }

  const students = Array.from(studentMap.values());

  // Compute stats
  const safeCount = students.filter((s) => s.status === "safe").length;
  const warningCount = students.filter((s) => s.status === "warning").length;
  const criticalCount = students.filter((s) => s.status === "critical").length;

  // Mentees
  const mentees = profile.mentoredStudents.map((s) => {
    const summary = summarizeStudent(s.courseEnrollments, s.currentSemester, thresholds);

    return {
      id: s.userId,
      profileId: s.id,
      name: s.user.name,
      email: s.user.email,
      attendance: summary.attendance,
      internalMarks: summary.marks,
      status: summary.status,
    };
  });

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
 * Get a specific student's full profile (for faculty viewing a student).
 * Includes ML prediction data and fetches real-time ML analysis.
 */
export async function getStudentProfileForFaculty(studentUserId: string) {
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

  const prediction = await getPrediction(studentUserId);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    department: (user as any).department?.name || "Unknown",
    semester: profile.currentSemester,
    division: profile.division,
    prnNumber: profile.prnNumber,
    admissionType: profile.admissionType,
    activeBacklogs: profile.activeBacklogs,
    isHosteler: profile.isHosteler,
    commuteHours: profile.commuteHours,
    financialStressFlag: profile.financialStressFlag,
    attendance: summary.attendance,
    internalMarks: summary.marks,
    status: summary.status,
    subjects,
    mentor: profile.mentor
      ? { id: profile.mentor.userId, name: profile.mentor.user.name, email: profile.mentor.user.email }
      : null,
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
        user: { department: { code: role.departmentCode } },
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

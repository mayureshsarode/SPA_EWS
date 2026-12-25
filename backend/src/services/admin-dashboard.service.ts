import prisma from "../config/prisma";
import { ACTIVE_USER, getDepartmentScope } from "./access.service";
import { today } from "../lib/dates";
import { getThresholds } from "./config.service";
import { CURRENT_RECORD, currentSummary, getAllSummaries } from "./semester-record.service";

/** What is waiting for the people who run a department or the college. */
async function getTodo(userId: string, scope: string | null) {
  const user = { ...ACTIVE_USER, ...(scope && { departmentId: scope }) };
  const [pendingLeaves, withoutMentor, withoutBatch, overdueFollowUps, departmentsWithoutHod, uncoordinated] = await Promise.all([
    prisma.leaveRequest.count({
      where: {
        status: "PENDING",
        // The super admin decides only on what an HOD asks for
        requester: { userId: { not: userId }, user, ...(!scope && { adminRole: { not: "NONE" } }) },
      },
    }),
    prisma.studentProfile.count({ where: { user, mentorId: null } }),
    prisma.studentProfile.count({ where: { user, batchNumber: null } }),
    prisma.followUp.count({ where: { outcome: "PENDING", reviewDate: { lt: new Date(today()) }, student: { user } } }),
    prisma.department.count({
      where: {
        active: true,
        ...(scope && { id: scope }),
        users: { none: { deactivatedAt: null, role: "FACULTY", facultyProfile: { adminRole: { not: "NONE" } } } },
      },
    }),
    prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM (
        SELECT DISTINCT d.code, s."currentSemester" AS semester, s.division
        FROM "StudentProfile" s JOIN "User" u ON u.id = s."userId" JOIN "Department" d ON d.id = u."departmentId"
        WHERE d.active AND u."deactivatedAt" IS NULL AND (${scope}::text IS NULL OR d.id = ${scope})
      ) x
      WHERE NOT EXISTS (
        SELECT 1 FROM "DivisionCoordinator" c
        WHERE c."departmentCode" = x.code AND c.semester = x.semester AND c.division = x.division
      )`,
  ]);
  return {
    pendingLeaves, withoutMentor, withoutBatch, overdueFollowUps, departmentsWithoutHod,
    divisionsWithoutCoordinator: uncoordinated[0].count,
  };
}

/** The students of the college or of one department with their results, the ones at risk included. */
export async function getDepartmentStudents(userId: string) {
  const scope = await getDepartmentScope(userId);
  const [thresholds, students] = await Promise.all([
    getThresholds(),
    prisma.studentProfile.findMany({
      where: { user: { ...ACTIVE_USER, ...(scope && { departmentId: scope }) } },
      select: {
        userId: true, prnNumber: true, division: true, currentSemester: true,
        user: { select: { name: true, department: { select: { code: true } } } },
        mentor: { select: { user: { select: { name: true } } } },
        semesterRecords: CURRENT_RECORD,
      },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  return students.map((s) => {
    const { attendance, marks, status, lowIn } = currentSummary(s.semesterRecords, thresholds);
    return {
      id: s.userId, prn: s.prnNumber, name: s.user.name, department: s.user.department.code,
      semester: s.currentSemester, division: s.division, mentor: s.mentor?.user.name ?? null,
      attendance, internalMarks: marks, status, lowIn,
    };
  });
}

/**
 * The numbers of the college, or of the department this person looks after.
 */
export async function getAdminDashboard(userId: string) {
  const scope = await getDepartmentScope(userId);
  const user = { ...ACTIVE_USER, ...(scope && { departmentId: scope }) };
  const [userCount, studentCount, facultyCount, deptCount, students, todo] =
    await Promise.all([
      prisma.user.count({ where: user }),
      prisma.studentProfile.count({ where: { user } }),
      prisma.facultyProfile.count({ where: { user } }),
      prisma.department.count({ where: { active: true, ...(scope && { id: scope }) } }),
      getThresholds().then((thresholds) => getAllSummaries(thresholds, scope)),
      getTodo(userId, scope),
    ]);

  // Compute risk distribution
  const counts = { safe: 0, warning: 0, critical: 0 };
  for (const s of students) counts[s.status]++;

  return {
    totalUsers: userCount,
    totalStudents: studentCount,
    totalFaculty: facultyCount,
    totalDepartments: deptCount,
    riskDistribution: counts,
    activeAlerts: counts.warning + counts.critical,
    todo,
  };
}

/** Attendance per department in the last eight weeks, from the lectures saved with a date. */
async function getWeeklyAttendance(departmentId: string | null) {
  const rows = await prisma.$queryRaw<{ week: string; code: string; percent: number }[]>`
    SELECT to_char(date_trunc('week', l.date), 'YYYY-MM-DD') AS week, d.code,
      (100.0 * count(*) FILTER (WHERE a.status = 'PRESENT') / count(*))::float8 AS percent
    FROM "LectureAttendance" a
    JOIN "Lecture" l ON l.id = a."lectureId"
    JOIN "CourseEnrollment" e ON e.id = a."enrollmentId"
    JOIN "StudentProfile" s ON s.id = e."studentId"
    JOIN "User" u ON u.id = s."userId"
    JOIN "Department" d ON d.id = u."departmentId"
    WHERE d.active AND (${departmentId}::text IS NULL OR d.id = ${departmentId})
      AND a.status IN ('PRESENT', 'ABSENT') AND l.date >= date_trunc('week', now()) - interval '7 weeks'
    GROUP BY 1, 2 ORDER BY 1`;
  const weeks = new Map<string, Record<string, string | number>>();
  for (const { week, code, percent } of rows) {
    const entry = weeks.get(week) ?? { week };
    entry[code] = Math.round(percent);
    weeks.set(week, entry);
  }
  return [...weeks.values()];
}

/**
 * How the departments are doing. An HOD sees only the own department.
 */
export async function getLeadershipData(userId: string) {
  const scope = await getDepartmentScope(userId);
  const thresholds = await getThresholds();
  const [departments, students, attendanceByWeek, followUps] = await Promise.all([
    prisma.department.findMany({ where: { active: true, ...(scope && { id: scope }) }, orderBy: { name: "asc" } }),
    getAllSummaries(thresholds, scope),
    getWeeklyAttendance(scope),
    prisma.followUp.groupBy({
      by: ["outcome"],
      where: { student: { user: { department: { active: true }, ...(scope && { departmentId: scope }) } } },
      _count: { id: true },
    }),
  ]);

  const deptData = departments.map((dept) => {
    const riskDistribution = { safe: 0, warning: 0, critical: 0 };
    const semesters: Record<number, { total: number; atRisk: number; critical: number }> = {};
    let totalAttendance = 0, totalMarks = 0, studentCount = 0, markedCount = 0;

    for (const summary of students) {
      if (summary.departmentId !== dept.id) continue;
      studentCount++;
      totalAttendance += summary.attendance;
      if (summary.marks !== null) {
        totalMarks += summary.marks;
        markedCount++;
      }
      riskDistribution[summary.status]++;

      const cell = (semesters[summary.semester] ??= { total: 0, atRisk: 0, critical: 0 });
      cell.total++;
      if (summary.status !== "safe") cell.atRisk++;
      if (summary.status === "critical") cell.critical++;
    }

    return {
      id: dept.id,
      code: dept.code,
      name: dept.name,
      studentCount,
      avgAttendance: studentCount > 0 ? Math.round(totalAttendance / studentCount) : 0,
      avgMarks: markedCount > 0 ? Math.round(totalMarks / markedCount) : null,
      riskDistribution,
      semesters,
    };
  });

  return {
    departments: deptData,
    attendanceByWeek,
    followUps: Object.fromEntries(followUps.map((f) => [f.outcome, f._count.id])),
    totals: {
      totalStudents: deptData.reduce((s, d) => s + d.studentCount, 0),
      totalSafe: deptData.reduce((s, d) => s + d.riskDistribution.safe, 0),
      totalWarning: deptData.reduce((s, d) => s + d.riskDistribution.warning, 0),
      totalCritical: deptData.reduce((s, d) => s + d.riskDistribution.critical, 0),
    },
  };
}

import prisma from "../config/prisma";
import { ACTIVE_STUDENT } from "./access.service";
import { getThresholds } from "./config.service";
import { getAllSummaries } from "./semester-record.service";

/**
 * Returns institution-wide stats for the admin dashboard.
 */
export async function getAdminDashboard() {
  const [userCount, studentCount, facultyCount, deptCount, students] =
    await Promise.all([
      prisma.user.count({ where: { deactivatedAt: null } }),
      prisma.studentProfile.count({ where: ACTIVE_STUDENT }),
      prisma.facultyProfile.count({ where: { user: { deactivatedAt: null } } }),
      prisma.department.count(),
      getThresholds().then(getAllSummaries),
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
  };
}

/** Attendance per department in the last eight weeks, from the lectures saved with a date. */
async function getWeeklyAttendance() {
  const rows = await prisma.$queryRaw<{ week: string; code: string; percent: number }[]>`
    SELECT to_char(date_trunc('week', l.date), 'YYYY-MM-DD') AS week, d.code,
      (100.0 * count(*) FILTER (WHERE a.status = 'PRESENT') / count(*))::float8 AS percent
    FROM "LectureAttendance" a
    JOIN "Lecture" l ON l.id = a."lectureId"
    JOIN "CourseEnrollment" e ON e.id = a."enrollmentId"
    JOIN "StudentProfile" s ON s.id = e."studentId"
    JOIN "User" u ON u.id = s."userId"
    JOIN "Department" d ON d.id = u."departmentId"
    WHERE a.status IN ('PRESENT', 'ABSENT') AND l.date >= date_trunc('week', now()) - interval '7 weeks'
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
 * Get leadership dashboard data — cross-department analytics.
 */
export async function getLeadershipData() {
  const thresholds = await getThresholds();
  const [departments, students, attendanceByWeek, followUps] = await Promise.all([
    prisma.department.findMany(),
    getAllSummaries(thresholds),
    getWeeklyAttendance(),
    prisma.followUp.groupBy({ by: ["outcome"], _count: { id: true } }),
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

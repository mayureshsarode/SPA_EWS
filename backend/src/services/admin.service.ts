import prisma from "../config/prisma";
import bcrypt from "bcrypt";
import { csvRow } from "../lib/csv";
import { parseDate } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { attendancePercent, CIE_TESTS, cieScore, riskStatus } from "../lib/risk";
import { assertStrongPassword } from "../lib/login-guard";
import { ACTIVE_STUDENT, currentOfferings, getDepartmentScope } from "./access.service";
import { recheckAccount } from "../middleware/auth";
import { getThresholds } from "./config.service";
import { markPredictionsStale } from "./prediction-cache.service";
import { getAllSummaries, refreshStudents } from "./semester-record.service";

const USER_ROLES = ["STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"];

function assertInScope(scope: string | null, departmentId: string | undefined) {
  if (scope !== null && departmentId !== scope) {
    throw httpError(403, "You can only manage your own department");
  }
}

/** For changes that affect the whole college. */
async function assertWholeCollege(userId: string) {
  if ((await getDepartmentScope(userId)) !== null) throw httpError(403, "Only a super admin can do this");
}

/** Finds a department and checks that this admin may manage it. */
async function managedDepartment(where: { id: string } | { code: string }, userId: string) {
  if (Object.values(where).some((v) => typeof v !== "string")) throw httpError(400, "A department is required");
  const [department, scope] = await Promise.all([
    prisma.department.findUnique({ where: where as { id: string } }),
    getDepartmentScope(userId),
  ]);
  if (!department) throw httpError(404, "Department not found");
  assertInScope(scope, department.id);
  return department;
}

function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw httpError(400, `${field} is required`);
}

// ─── Existing Read Operations (kept) ─────────────────────────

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

/**
 * Returns all departments with stats.
 */
export async function getDepartments() {
  const [departments, users] = await Promise.all([
    prisma.department.findMany({ include: { _count: { select: { courses: true } } } }),
    prisma.user.groupBy({ by: ["departmentId", "role"], where: { deactivatedAt: null }, _count: { id: true } }),
  ]);
  const count = (departmentId: string, role: string) =>
    users.find((u) => u.departmentId === departmentId && u.role === role)?._count.id ?? 0;

  return departments.map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    isFirstYear: d.isFirstYear,
    studentCount: count(d.id, "STUDENT"),
    facultyCount: count(d.id, "FACULTY"),
    courseCount: d._count.courses,
  }));
}

export const USERS_PER_PAGE = 50;

/**
 * Returns one page of users with search and role filter, or all of them when no page is given.
 * Dept admins only see their department users.
 */
export async function getUsers(search?: string, role?: string, requestingUserId?: string, page?: number) {
  const where: any = {};

  if (role && role !== "all") {
    where.role = role.toUpperCase();
  }

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  // Dept admins only see their own department
  if (requestingUserId) {
    const scope = await getDepartmentScope(requestingUserId);
    if (scope !== null) where.departmentId = scope;
  }

  const [total, users] = await Promise.all([prisma.user.count({ where }), prisma.user.findMany({
    where,
    ...(page && { take: USERS_PER_PAGE, skip: (page - 1) * USERS_PER_PAGE }),
    include: {
      department: true,
      studentProfile: { select: { prnNumber: true, currentSemester: true, division: true, mentorId: true } },
      facultyProfile: { select: { id: true, designation: true, adminRole: true, classCoordinatorFor: true } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }], // the id keeps people with the same name in one order across pages
  })]);

  return { total, perPage: USERS_PER_PAGE, users: users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    department: u.department.name,
    departmentCode: u.department.code,
    departmentId: u.departmentId,
    studentProfile: u.studentProfile || null,
    facultyProfile: u.facultyProfile || null,
    createdAt: u.createdAt,
    active: !u.deactivatedAt,
  })) };
}

/**
 * Returns all courses with offering details.
 * Dept admins only see their department courses.
 */
export async function getCourses(requestingUserId?: string) {
  const where: any = {};

  // Dept admins only see their own department
  if (requestingUserId) {
    const scope = await getDepartmentScope(requestingUserId);
    if (scope !== null) where.departmentId = scope;
  }

  const courses = await prisma.course.findMany({
    where,
    include: {
      department: true,
      offerings: {
        include: {
          faculty: {
            include: { user: { select: { name: true } } },
          },
          _count: { select: { enrollments: true } },
        },
      },
    },
  });

  return courses.map((c) => ({
    id: c.id,
    courseCode: c.courseCode,
    name: c.name,
    credits: c.credits,
    department: c.department.name,
    isElective: c.isElective,
    offerings: c.offerings.map((o) => ({
      id: o.id,
      academicYear: o.academicYear,
      semester: o.semester,
      division: o.divisionTarget,
      faculty: o.faculty?.user?.name,
      enrolledStudents: o._count.enrollments,
      lecturesConducted: o.lecturesConducted,
    })),
  }));
}

// ─── New Write Operations ────────────────────────────────────

/**
 * Create a single user (student or faculty).
 */
export async function createUser(data: {
  name: string;
  email: string;
  password: string;
  role: string;
  departmentId: string;
  // Student-specific
  prnNumber?: string;
  currentSemester?: number;
  division?: string;
  admissionType?: string;
  academicYear?: string;
  coreBranchCode?: string; // for first-year students, whose department is FY
  // Faculty-specific
  designation?: string;
}, createdByUserId: string) {
  for (const field of ["name", "email", "password", "role", "departmentId"] as const) {
    requireText(data[field], field);
  }
  assertStrongPassword(data.password);
  const role = data.role.toUpperCase();
  if (!USER_ROLES.includes(role)) throw httpError(400, `role must be one of ${USER_ROLES.join(", ")}`);
  // Without a PRN no student profile is created, and the student's pages cannot load
  if (role === "STUDENT") requireText(data.prnNumber, "prnNumber");

  const scope = await getDepartmentScope(createdByUserId);
  assertInScope(scope, data.departmentId);
  if (scope !== null && role === "SUPER_ADMIN") {
    throw httpError(403, "Only a super admin can create super admin accounts");
  }

  const department = await prisma.department.findUnique({ where: { id: data.departmentId } });
  if (!department) throw httpError(400, "Department not found");

  const passwordHash = await bcrypt.hash(data.password, 10);

  // Check if email already exists
  const existing = await prisma.user.findUnique({ where: { email: data.email.toLowerCase().trim() } });
  if (existing) {
    throw Object.assign(new Error("Email already exists"), { statusCode: 400 });
  }

  const user = await prisma.user.create({
    data: {
      email: data.email.toLowerCase().trim(),
      passwordHash,
      name: data.name,
      role: role as any,
      departmentId: data.departmentId,
      ...(role === "STUDENT" && data.prnNumber ? {
        studentProfile: {
          create: {
            prnNumber: data.prnNumber,
            admissionType: (data.admissionType?.toUpperCase() || "REGULAR") as any,
            coreBranchCode: data.coreBranchCode || department.code,
            academicYear: data.academicYear || "2024-25",
            currentSemester: data.currentSemester || 3,
            division: data.division || "A",
          },
        },
      } : {}),
      ...(role === "FACULTY" ? {
        facultyProfile: {
          create: {
            designation: data.designation || "Assistant Professor",
          },
        },
      } : {}),
    },
    include: { department: true },
  });

  // Audit log
  await prisma.auditLog.create({
    data: {
      action: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      userId: createdByUserId,
      details: JSON.stringify({ name: data.name, email: data.email, role }),
    },
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department.name,
  };
}

/**
 * Update user details.
 */
export async function updateUser(userId: string, data: {
  name?: string;
  email?: string;
  departmentId?: string;
  // Student fields
  currentSemester?: number;
  division?: string;
  // Faculty fields
  designation?: string;
}, updatedByUserId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { studentProfile: true, facultyProfile: true },
  });

  if (!user) {
    throw Object.assign(new Error("User not found"), { statusCode: 404 });
  }

  const scope = await getDepartmentScope(updatedByUserId);
  assertInScope(scope, user.departmentId);
  if (data.departmentId) assertInScope(scope, data.departmentId);
  if (scope !== null && user.role === "SUPER_ADMIN") {
    throw httpError(403, "Only a super admin can change super admin accounts");
  }

  // Update base user fields
  const updateData: any = {};
  if (data.name) updateData.name = data.name;
  if (data.email) updateData.email = data.email.toLowerCase().trim();
  if (data.departmentId) updateData.departmentId = data.departmentId;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: updateData,
    include: { department: true },
  });

  // Update student profile if applicable
  if (user.studentProfile && (data.currentSemester || data.division)) {
    const studentUpdate: any = {};
    if (data.currentSemester) studentUpdate.currentSemester = data.currentSemester;
    if (data.division) studentUpdate.division = data.division;
    await prisma.$transaction(async (tx) => {
      const { id } = await tx.studentProfile.update({ where: { userId }, data: studentUpdate });
      if (data.currentSemester) await refreshStudents(tx, [id]); // other courses now count
    });
  }

  // Update faculty profile if applicable
  if (user.facultyProfile && data.designation) {
    await prisma.facultyProfile.update({
      where: { userId },
      data: { designation: data.designation },
    });
  }

  // Audit log
  await prisma.auditLog.create({
    data: {
      action: "USER_UPDATED",
      entityType: "User",
      entityId: userId,
      userId: updatedByUserId,
      details: JSON.stringify({ ...data, password: undefined }), // the edit form posts a password field
    },
  });

  return {
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role,
    department: updated.department.name,
  };
}

/**
 * Signs a user out for good, or lets them in again. Everything recorded about them stays.
 */
export async function setUserActive(userId: string, active: unknown, adminUserId: string) {
  if (typeof active !== "boolean") throw httpError(400, "active must be true or false");
  if (userId === adminUserId) throw httpError(400, "Cannot deactivate your own account");
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw httpError(404, "User not found");
  const scope = await getDepartmentScope(adminUserId);
  assertInScope(scope, user.departmentId);
  if (scope !== null && user.role === "SUPER_ADMIN") throw httpError(403, "Only a super admin can change super admin accounts");

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { deactivatedAt: active ? null : new Date() } }),
    prisma.auditLog.create({
      data: {
        action: active ? "USER_REACTIVATED" : "USER_DEACTIVATED",
        entityType: "User",
        entityId: userId,
        userId: adminUserId,
        details: JSON.stringify({ name: user.name, email: user.email }),
      },
    }),
  ]);
  recheckAccount(userId);
  return { message: `${user.name} ${active ? "can sign in again" : "is deactivated"}` };
}

/**
 * Deletes an account and the person's own records. The history of what they did stays,
 * shown under "Deleted user".
 */
export async function deleteUser(userId: string, deletedByUserId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw Object.assign(new Error("User not found"), { statusCode: 404 });
  }

  // Don't allow deleting yourself
  if (userId === deletedByUserId) {
    throw Object.assign(new Error("Cannot delete your own account"), { statusCode: 400 });
  }

  if ((await getDepartmentScope(deletedByUserId)) !== null) {
    throw httpError(403, "Only a super admin can delete accounts permanently. Deactivate the account instead.");
  }

  // Deleting a teacher must never delete the marks of the students they teach
  const [taughtEnrollments, submittedLeaves] = await Promise.all([
    prisma.courseEnrollment.count({ where: { offering: { faculty: { userId } } } }),
    prisma.leaveRequest.count({ where: { requester: { userId } } }),
  ]);
  if (taughtEnrollments > 0) {
    throw httpError(409, `Cannot delete ${user.name}: students are enrolled in their courses. Reassign the courses first.`);
  }
  if (submittedLeaves > 0) {
    throw httpError(409, `Cannot delete ${user.name}: they have submitted ${submittedLeaves} leave request(s).`);
  }

  // All or nothing: a failure part-way must not leave a half-deleted account
  await prisma.$transaction([
    prisma.cIEAssessment.deleteMany({ where: { enrollment: { student: { userId } } } }),
    prisma.courseEnrollment.deleteMany({ where: { student: { userId } } }),
    prisma.externalAssessment.deleteMany({ where: { student: { userId } } }),
    prisma.academicHistory.deleteMany({ where: { student: { userId } } }),
    prisma.lMSEngagement.deleteMany({ where: { student: { userId } } }),
    prisma.leaveRequest.deleteMany({ where: { student: { userId } } }),
    prisma.studentProfile.deleteMany({ where: { userId } }),
    prisma.courseOffering.deleteMany({ where: { faculty: { userId } } }),
    prisma.divisionCoordinator.deleteMany({ where: { faculty: { userId } } }),
    prisma.facultyProfile.deleteMany({ where: { userId } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

  recheckAccount(userId);

  await prisma.auditLog.create({
    data: {
      action: "USER_DELETED",
      entityType: "User",
      entityId: userId,
      userId: deletedByUserId,
      details: JSON.stringify({ deletedUser: user.name, email: user.email }),
    },
  });

  return { message: `User ${user.name} deleted successfully` };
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

/**
 * Get paginated audit log entries.
 */
export async function getAuditLog(options: {
  search?: string;
  action?: string;
  limit?: number;
  offset?: number;
}, requestingUserId: string) {
  const where: any = {};
  const scope = await getDepartmentScope(requestingUserId);
  if (scope !== null) where.user = { departmentId: scope }; // dept admins see their own department's history
  if (options.action && options.action !== "all") {
    where.action = options.action;
  }
  if (options.search) {
    where.OR = [
      { action: { contains: options.search, mode: "insensitive" } },
      { entityType: { contains: options.search, mode: "insensitive" } },
      { details: { contains: options.search, mode: "insensitive" } },
      { user: { name: { contains: options.search, mode: "insensitive" } } },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: options.limit || 50,
      skip: options.offset || 0,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    logs: logs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      user: l.user,
      details: l.details ? JSON.parse(l.details) : null,
      createdAt: l.createdAt,
    })),
    total,
    limit: options.limit || 50,
    offset: options.offset || 0,
  };
}

const MIN_HISTORY_DAYS = 180;

/** Old history. Mentors' notes from before follow-ups existed are student records, so they are left out. */
function oldHistory(before: unknown) {
  const date = parseDate(before, "before");
  if (Date.now() - date.getTime() < MIN_HISTORY_DAYS * 24 * 60 * 60 * 1000) {
    throw httpError(400, `Only history older than ${MIN_HISTORY_DAYS} days can be cleaned`);
  }
  return { createdAt: { lt: date }, entityType: { not: "StudentCounselling" } };
}

/** The history that cleanAuditLog() would delete, as a file to keep. */
export async function exportOldAuditLog(before: unknown, userId: string) {
  await assertWholeCollege(userId);
  const logs = await prisma.auditLog.findMany({
    where: oldHistory(before),
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  const rows = logs.map((l) => csvRow([
    l.createdAt.toISOString(), l.action, l.user?.name ?? "Deleted user", l.user?.email ?? "", l.entityType, l.entityId, l.details ?? "",
  ]));
  return { count: logs.length, csv: ["Date,Action,User,Email,Type,Record,Details", ...rows].join("\n") };
}

/** Deletes old history. The count of the downloaded copy must match, so nothing unsaved is lost. */
export async function cleanAuditLog(data: { before?: unknown; count?: unknown }, userId: string) {
  await assertWholeCollege(userId);
  const where = oldHistory(data.before);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.auditLog.deleteMany({ where });
    if (count !== data.count) throw httpError(409, "The history has changed since the copy was downloaded. Download it again.");
    await tx.auditLog.create({
      data: {
        action: "HISTORY_CLEANED",
        entityType: "AuditLog",
        entityId: "bulk",
        userId,
        details: JSON.stringify({ before: data.before, entries: count }),
      },
    });
  });
  return { message: `${data.count} old entries deleted` };
}

/**
 * Save system thresholds.
 */
export async function saveThresholds(data: {
  attendance_threshold?: number;
  marks_threshold?: number;
}, userId: string) {
  await assertWholeCollege(userId);
  for (const key of ["attendance_threshold", "marks_threshold"] as const) {
    const value = data[key];
    if (value !== undefined && !(typeof value === "number" && value >= 0 && value <= 100)) {
      throw httpError(400, `${key} must be a number between 0 and 100`);
    }
  }

  const updates: Promise<any>[] = [];

  if (data.attendance_threshold !== undefined) {
    updates.push(
      prisma.systemConfig.upsert({
        where: { key: "attendance_threshold" },
        update: { value: String(data.attendance_threshold) },
        create: { key: "attendance_threshold", value: String(data.attendance_threshold) },
      })
    );
  }

  if (data.marks_threshold !== undefined) {
    updates.push(
      prisma.systemConfig.upsert({
        where: { key: "marks_threshold" },
        update: { value: String(data.marks_threshold) },
        create: { key: "marks_threshold", value: String(data.marks_threshold) },
      })
    );
  }

  await Promise.all(updates);
  await markPredictionsStale({}); // the limits decide the minimum risk level

  // Audit log
  await prisma.auditLog.create({
    data: {
      action: "THRESHOLDS_UPDATED",
      entityType: "SystemConfig",
      entityId: "thresholds",
      userId,
      details: JSON.stringify(data),
    },
  });

  return { message: "Thresholds saved successfully" };
}

export { getThresholds };

// ─── Course CRUD ─────────────────────────────────────────────

export async function createCourse(data: {
  courseCode: string;
  name: string;
  credits: number;
  departmentId: string;
  isElective?: boolean;
}, userId: string) {
  for (const field of ["courseCode", "name", "departmentId"] as const) requireText(data[field], field);
  if (!Number.isInteger(data.credits) || data.credits < 0) {
    throw httpError(400, "credits must be a whole number");
  }
  assertInScope(await getDepartmentScope(userId), data.departmentId);

  // Codes are unique per department, matching the database constraint
  const existing = await prisma.course.findFirst({
    where: { courseCode: data.courseCode.toUpperCase(), departmentId: data.departmentId },
  });
  if (existing) throw Object.assign(new Error("Course code already exists in this department"), { statusCode: 400 });

  const course = await prisma.course.create({
    data: {
      courseCode: data.courseCode.toUpperCase(),
      name: data.name,
      credits: data.credits,
      departmentId: data.departmentId,
      isElective: data.isElective || false,
    },
    include: { department: true },
  });

  await prisma.auditLog.create({
    data: { action: "COURSE_CREATED", entityType: "Course", entityId: course.id, userId, details: JSON.stringify(data) },
  });

  return { id: course.id, courseCode: course.courseCode, name: course.name, department: course.department.name, credits: course.credits };
}

export async function updateCourse(courseId: string, data: {
  name?: string;
  credits?: number;
  departmentId?: string;
  isElective?: boolean;
}, userId: string) {
  const current = await prisma.course.findUnique({ where: { id: courseId } });
  if (!current) throw httpError(404, "Course not found");
  const scope = await getDepartmentScope(userId);
  assertInScope(scope, current.departmentId);
  if (data.departmentId) assertInScope(scope, data.departmentId);

  const { name, credits, departmentId, isElective } = data;
  const updated = await prisma.course.update({
    where: { id: courseId },
    data: { name, credits, departmentId, isElective },
    include: { department: true },
  });

  await prisma.auditLog.create({
    data: { action: "COURSE_UPDATED", entityType: "Course", entityId: courseId, userId, details: JSON.stringify(data) },
  });

  return { id: updated.id, courseCode: updated.courseCode, name: updated.name, department: updated.department.name };
}

export async function deleteCourse(courseId: string, userId: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) throw Object.assign(new Error("Course not found"), { statusCode: 404 });

  assertInScope(await getDepartmentScope(userId), course.departmentId);

  // Delete test marks, enrollments and offerings first, all or nothing
  await prisma.$transaction(async (tx) => {
    const enrolled = await tx.courseEnrollment.findMany({ where: { offering: { courseId } }, select: { studentId: true } });
    await tx.cIEAssessment.deleteMany({ where: { enrollment: { offering: { courseId } } } });
    await tx.courseEnrollment.deleteMany({ where: { offering: { courseId } } });
    await tx.courseOffering.deleteMany({ where: { courseId } });
    await tx.course.delete({ where: { id: courseId } });
    await refreshStudents(tx, enrolled.map((e) => e.studentId)); // the course no longer counts
  }, { maxWait: 10000, timeout: 20000 });

  await prisma.auditLog.create({
    data: { action: "COURSE_DELETED", entityType: "Course", entityId: courseId, userId, details: JSON.stringify({ name: course.name }) },
  });

  return { message: `Course ${course.name} deleted successfully` };
}

// ─── Department CRUD ──────────────────────────────────────────

export async function createDepartment(data: {
  name: string;
  code: string;
  isFirstYear?: boolean;
}, userId: string) {
  await assertWholeCollege(userId);
  requireText(data.name, "name");
  requireText(data.code, "code");
  const existing = await prisma.department.findFirst({ where: { code: data.code.toUpperCase() } });
  if (existing) throw Object.assign(new Error("Department code already exists"), { statusCode: 400 });

  const dept = await prisma.department.create({
    data: {
      name: data.name,
      code: data.code.toUpperCase(),
      isFirstYear: data.isFirstYear || false,
    },
  });

  await prisma.auditLog.create({
    data: { action: "DEPARTMENT_CREATED", entityType: "Department", entityId: dept.id, userId, details: JSON.stringify(data) },
  });

  return dept;
}

export async function updateDepartment(deptId: string, data: { name?: string; code?: string }, userId: string) {
  const { name, code } = data;
  const department = await managedDepartment({ id: deptId }, userId);
  // Batches and coordinators refer to the code
  if (code !== undefined && code.toUpperCase() !== department.code) await assertWholeCollege(userId);
  const updated = await prisma.department.update({
    where: { id: deptId },
    data: { name, code: code?.toUpperCase() },
  });

  await prisma.auditLog.create({
    data: { action: "DEPARTMENT_UPDATED", entityType: "Department", entityId: deptId, userId, details: JSON.stringify(data) },
  });

  return updated;
}

export async function deleteDepartment(deptId: string, userId: string) {
  await assertWholeCollege(userId);
  // Check for associated users
  const userCount = await prisma.user.count({ where: { departmentId: deptId } });
  if (userCount > 0) {
    throw Object.assign(
      new Error(`Cannot delete department: ${userCount} user(s) are still assigned. Reassign or remove them first.`),
      { statusCode: 400 }
    );
  }

  // Check for associated courses
  const courseCount = await prisma.course.count({ where: { departmentId: deptId } });
  if (courseCount > 0) {
    throw Object.assign(
      new Error(`Cannot delete department: ${courseCount} course(s) are still assigned. Remove them first.`),
      { statusCode: 400 }
    );
  }

  const dept = await prisma.department.delete({ where: { id: deptId } });

  await prisma.auditLog.create({
    data: { action: "DEPARTMENT_DELETED", entityType: "Department", entityId: deptId, userId, details: JSON.stringify({ code: dept.code, name: dept.name }) },
  });

  return { message: `Department "${dept.name}" deleted successfully.` };
}

// ─── Assignments Engine ───────────────────────────────────────

async function activeFaculty(userId: string) {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId },
    include: { user: { select: { deactivatedAt: true, name: true } } },
  });
  if (!profile) throw httpError(404, "Faculty not found");
  if (profile.user.deactivatedAt) throw httpError(400, `${profile.user.name} is deactivated`);
  return profile;
}

export async function assignMentor(studentUserId: string, mentorUserId: string, adminUserId: string) {
  const mentorProfile = await activeFaculty(mentorUserId);
  const studentProfile = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    include: { user: { select: { departmentId: true } } },
  });
  if (!studentProfile) throw Object.assign(new Error("Student not found"), { statusCode: 404 });
  assertInScope(await getDepartmentScope(adminUserId), studentProfile.user.departmentId);

  await prisma.studentProfile.update({
    where: { userId: studentUserId },
    data: { mentorId: mentorProfile.id },
  });

  await prisma.auditLog.create({
    data: {
      action: "MENTOR_ASSIGNED",
      entityType: "StudentProfile",
      entityId: studentProfile.id,
      userId: adminUserId,
      details: JSON.stringify({ studentUserId, mentorUserId }),
    },
  });

  return { message: "Mentor assigned successfully" };
}

export async function assignClassCoordinator(facultyUserId: string, departmentId: string, semester: number, division: string, adminUserId: string) {
  const dept = await managedDepartment({ id: departmentId }, adminUserId);
  const facultyProfile = await activeFaculty(facultyUserId);

  // Upsert coordinator record
  await prisma.divisionCoordinator.upsert({
    where: {
      departmentCode_semester_division: {
        departmentCode: dept.code,
        semester,
        division,
      },
    },
    update: { facultyId: facultyProfile.id },
    create: { facultyId: facultyProfile.id, departmentCode: dept.code, semester, division },
  });

  await prisma.auditLog.create({
    data: {
      action: "CC_ASSIGNED",
      entityType: "DivisionCoordinator",
      entityId: facultyProfile.id,
      userId: adminUserId,
      details: JSON.stringify({ facultyUserId, departmentId, semester, division }),
    },
  });

  return { message: "Class Coordinator assigned successfully" };
}

// ─── Division & Batch Management ──────────────────────────────

// First-year students belong to the FY department whatever branch they will join, so batches
// are matched on the student's department and not on coreBranchCode.

/**
 * Get divisions for a department (from the divisions array on Department).
 * Also returns student counts per division.
 */
export async function getDivisions(departmentCode: string, semester: number | undefined, adminUserId: string) {
  const dept = await managedDepartment({ code: departmentCode }, adminUserId);
  const divGroups = await prisma.studentProfile.groupBy({
    by: ["division", "currentSemester"],
    where: { user: { departmentId: dept.id, deactivatedAt: null }, ...(semester && { currentSemester: semester }) },
    _count: { id: true },
    orderBy: [{ currentSemester: "asc" }, { division: "asc" }],
  });

  return {
    departmentCode: dept.code,
    departmentName: dept.name,
    divisions: dept.divisions,
    divisionStats: divGroups.map((d) => ({
      division: d.division,
      semester: d.currentSemester,
      studentCount: d._count.id,
    })),
  };
}

/**
 * Update the divisions array for a department.
 */
export async function updateDivisions(departmentId: string, divisions: string[], userId: string) {
  await managedDepartment({ id: departmentId }, userId);
  if (!Array.isArray(divisions) || divisions.some((d) => typeof d !== "string" || !d.trim())) {
    throw httpError(400, "divisions must be a list of names");
  }
  const updated = await prisma.department.update({
    where: { id: departmentId },
    data: { divisions },
  });

  await prisma.auditLog.create({
    data: {
      action: "DIVISIONS_UPDATED",
      entityType: "Department",
      entityId: departmentId,
      userId,
      details: JSON.stringify({ divisions }),
    },
  });

  return { departmentCode: updated.code, divisions: updated.divisions };
}

/** 'A1' is batch 1 of division 1. */
const batchNumber = (name: string) => name.charCodeAt(0) - 64;

/** The students of one division, in the order used for batches. */
const inDivision = (b: { departmentCode: string; semester: number; division: string }) => ({
  user: { department: { code: b.departmentCode }, deactivatedAt: null },
  currentSemester: b.semester,
  division: b.division,
});

/**
 * Get all batches for a department/division/semester, with their students.
 */
export async function getBatches(
  departmentCode: string,
  semester: number | undefined,
  division: string | undefined,
  adminUserId: string
) {
  await managedDepartment({ code: departmentCode }, adminUserId);
  const filter = { ...(semester && { semester }), ...(division && { division }) };
  const [batches, students] = await Promise.all([
    prisma.batch.findMany({
      where: { departmentCode, ...filter },
      include: { mentor: { include: { user: { select: { id: true, name: true } } } } },
      orderBy: [{ semester: "asc" }, { division: "asc" }, { name: "asc" }],
    }),
    prisma.studentProfile.findMany({
      where: {
        user: { department: { code: departmentCode }, deactivatedAt: null },
        ...(semester && { currentSemester: semester }),
        ...(division && { division }),
      },
      select: {
        userId: true, prnNumber: true, division: true, currentSemester: true, batchNumber: true,
        user: { select: { name: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  const person = (s: (typeof students)[number]) => ({ id: s.userId, name: s.user.name, prn: s.prnNumber });
  const inBatch = (b: (typeof batches)[number], s: (typeof students)[number]) =>
    s.division === b.division && s.currentSemester === b.semester && s.batchNumber === batchNumber(b.name);

  return {
    batches: batches.map((b) => {
      const list = students.filter((s) => inBatch(b, s)).map(person);
      return {
        id: b.id,
        name: b.name,
        division: b.division,
        departmentCode: b.departmentCode,
        semester: b.semester,
        capacity: b.capacity,
        studentCount: list.length,
        students: list,
        mentor: b.mentor ? { id: b.mentor.userId, name: b.mentor.user.name, profileId: b.mentor.id } : null,
      };
    }),
    withoutBatch: students
      .filter((s) => !batches.some((b) => inBatch(b, s)))
      .map((s) => ({ ...person(s), division: s.division, semester: s.currentSemester })),
  };
}

/**
 * Splits a division alphabetically into batches of batchSize, named A1, B1, C1 for division 1.
 * Running it again divides everyone anew; a batch that keeps its name keeps its mentor.
 */
export async function autoCreateBatches(
  departmentCode: string,
  semester: number,
  division: string,
  batchSize: number,
  userId: string
) {
  await managedDepartment({ code: departmentCode }, userId);
  requireText(division, "division");
  if (!Number.isInteger(semester)) throw httpError(400, "semester must be a whole number");
  if (!Number.isInteger(batchSize) || batchSize < 5 || batchSize > 100) {
    throw httpError(400, "batchSize must be a whole number from 5 to 100");
  }
  const where = { departmentCode, semester, division };
  const students = await prisma.studentProfile.findMany({
    where: inDivision(where),
    include: { user: { select: { name: true } } },
    orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
  });
  if (students.length === 0) throw httpError(400, "No students found in this division");

  // Extract division number for batch naming (SE-1 → 1, SE-12 → 12)
  const divNum = division.replace(/[^0-9]/g, "") || "1";
  const batchCount = Math.ceil(students.length / batchSize);
  if (batchCount > 26) throw httpError(400, "Choose a larger batch size");

  const batches = await prisma.$transaction(async (tx) => {
    const created = [];
    for (let i = 0; i < batchCount; i++) {
      const name = `${String.fromCharCode(65 + i)}${divNum}`;
      const members = students.slice(i * batchSize, (i + 1) * batchSize);
      const batch = await tx.batch.upsert({
        where: { departmentCode_semester_division_name: { ...where, name } },
        update: { capacity: batchSize },
        create: { ...where, name, capacity: batchSize },
      });
      await tx.studentProfile.updateMany({
        where: { id: { in: members.map((s) => s.id) } },
        data: { batchNumber: i + 1, ...(batch.mentorId && { mentorId: batch.mentorId }) },
      });
      created.push({ id: batch.id, name, studentCount: members.length });
    }
    // Larger batches than before leave some without students
    await tx.batch.deleteMany({ where: { ...where, id: { notIn: created.map((b) => b.id) } } });
    await tx.auditLog.create({
      data: {
        action: "BATCHES_AUTO_CREATED",
        entityType: "Batch",
        entityId: departmentCode,
        userId,
        details: JSON.stringify({ ...where, batchCount, batchSize }),
      },
    });
    return created;
  }, { maxWait: 10000, timeout: 20000 });

  return { division, batchCount, batches };
}

async function managedBatch(batchId: string, adminUserId: string) {
  requireText(batchId, "batchId");
  const batch = await prisma.batch.findUnique({ where: { id: batchId } });
  if (!batch) throw httpError(404, "Batch not found");
  await managedDepartment({ code: batch.departmentCode }, adminUserId);
  return batch;
}

/**
 * Assign a mentor to a batch. Cascades: updates ALL students in that batch.
 */
export async function assignBatchMentor(batchId: string, mentorUserId: string, adminUserId: string) {
  const batch = await managedBatch(batchId, adminUserId);
  requireText(mentorUserId, "mentorUserId");
  const mentorProfile = await activeFaculty(mentorUserId);

  const count = await prisma.$transaction(async (tx) => {
    await tx.batch.update({ where: { id: batchId }, data: { mentorId: mentorProfile.id } });
    const updated = await tx.studentProfile.updateMany({
      where: { ...inDivision(batch), batchNumber: batchNumber(batch.name) },
      data: { mentorId: mentorProfile.id },
    });
    await tx.auditLog.create({
      data: {
        action: "BATCH_MENTOR_ASSIGNED",
        entityType: "Batch",
        entityId: batchId,
        userId: adminUserId,
        details: JSON.stringify({
          batchName: batch.name,
          division: batch.division,
          mentor: mentorProfile.user.name,
          studentsUpdated: updated.count,
        }),
      },
    });
    return updated.count;
  });

  return { message: `Mentor assigned to batch ${batch.name}. ${count} students updated.`, studentsUpdated: count };
}

/**
 * Moves a student to a batch: its division, its mentor and the running courses of that division.
 */
export async function assignStudentToBatch(studentUserId: string, batchId: string, adminUserId: string) {
  const batch = await managedBatch(batchId, adminUserId);
  requireText(studentUserId, "studentUserId");
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    include: { user: { select: { name: true, department: { select: { code: true } } } } },
  });
  if (!student) throw httpError(404, "Student not found");
  if (student.user.department.code !== batch.departmentCode || student.currentSemester !== batch.semester) {
    throw httpError(400, "The student is in another department or semester than this batch");
  }

  // Only this year's classes, not last year's
  const offerings = await prisma.courseOffering.findMany({
    where: { divisionTarget: batch.division, semester: batch.semester },
    orderBy: { academicYear: "desc" },
  });
  const thisYear = offerings.filter((o) => o.academicYear === offerings[0].academicYear);

  await prisma.$transaction(async (tx) => {
    await tx.studentProfile.update({
      where: { userId: studentUserId },
      data: {
        division: batch.division,
        batchNumber: batchNumber(batch.name),
        ...(batch.mentorId && { mentorId: batch.mentorId }), // a batch without a mentor must not remove the student's own
      },
    });
    await tx.courseEnrollment.createMany({
      data: thisYear.map((o) => ({ studentId: student.id, offeringId: o.id })),
      skipDuplicates: true, // courses the student already has
    });
    await refreshStudents(tx, [student.id]);
    await tx.auditLog.create({
      data: {
        action: "STUDENT_BATCH_ASSIGNED",
        entityType: "StudentProfile",
        entityId: student.id,
        userId: adminUserId,
        details: JSON.stringify({ student: student.user.name, batchName: batch.name, division: batch.division }),
      },
    });
  });

  return {
    message: `${student.user.name} moved to batch ${batch.name}`,
    division: batch.division,
    batchNumber: batchNumber(batch.name),
    mentorInherited: !!batch.mentorId,
    coursesEnrolled: thisYear.length,
  };
}

// ─── CSV Export Helpers ───────────────────────────────────────

export async function exportUsersCSV(requestingUserId: string): Promise<string> {
  const scope = await getDepartmentScope(requestingUserId);
  const users = await prisma.user.findMany({
    where: scope !== null ? { departmentId: scope } : {},
    include: {
      department: true,
      studentProfile: true,
      facultyProfile: true,
    },
    orderBy: { role: "asc" },
  });

  const header = "Name,Email,Role,Department,PRN/Designation,Semester,Division";
  const rows = users.map((u) => {
    const extra = u.studentProfile
      ? [u.studentProfile.prnNumber, u.studentProfile.currentSemester, u.studentProfile.division]
      : [u.facultyProfile?.designation, "", ""];
    return csvRow([u.name, u.email, u.role, u.department.name, ...extra]);
  });

  return [header, ...rows].join("\n");
}

export async function exportCoursesCSV(requestingUserId: string): Promise<string> {
  const scope = await getDepartmentScope(requestingUserId);
  const courses = await prisma.course.findMany({
    where: scope !== null ? { departmentId: scope } : {},
    include: {
      department: true,
      offerings: {
        include: {
          faculty: { include: { user: { select: { name: true } } } },
          _count: { select: { enrollments: true } },
        },
      },
    },
  });

  const header = "Code,Name,Department,Credits,Semester,Division,Faculty,Enrolled";
  const rows: string[] = [];

  for (const c of courses) {
    if (c.offerings.length === 0) {
      rows.push(csvRow([c.courseCode, c.name, c.department.name, c.credits, "", "", "", 0]));
    } else {
      for (const o of c.offerings) {
        rows.push(csvRow([c.courseCode, c.name, c.department.name, c.credits, o.semester, o.divisionTarget, o.faculty?.user?.name || "Unassigned", o._count.enrollments]));
      }
    }
  }

  return [header, ...rows].join("\n");
}

// ─── Faculty Alerts ───────────────────────────────────────────

export async function getFacultyAlerts(facultyUserId: string) {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { id: true, name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return [];

  const thresholds = await getThresholds();
  const alerts: any[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const attPct = attendancePercent(e, offering.lecturesConducted);
      const marks = cieScore(e);
      const name = e.student?.user?.name || "Unknown";

      if (attPct < thresholds.attendance_threshold) {
        alerts.push({
          id: `att-${e.id}`,
          type: riskStatus(attPct, 100, thresholds),
          category: "attendance",
          title: `Low Attendance — ${name}`,
          message: `${name}'s attendance in ${offering.course.name} is ${attPct}%`,
          studentId: e.student?.user?.id,
          course: offering.course.name,
          value: attPct,
        });
      }
      if (marks !== null && marks < thresholds.marks_threshold) {
        alerts.push({
          id: `marks-${e.id}`,
          type: riskStatus(100, marks, thresholds),
          category: "marks",
          title: `Low CIE Marks — ${name}`,
          message: `${name}'s CIE marks in ${offering.course.name} are ${marks}/100`,
          studentId: e.student?.user?.id,
          course: offering.course.name,
          value: marks,
        });
      }
    }
  }

  return alerts.sort((a, b) => Number(b.type === "critical") - Number(a.type === "critical"));
}

// ─── Faculty Profile ────────────────────────────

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

// ─── Faculty Export CSVs ──────────────────────────────────────

export async function exportFacultyAttendanceCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: {
                include: { user: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,Attended,Conducted,Duty Leave / Exempted,Percentage";
  const rows: string[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const pct = attendancePercent(e, offering.lecturesConducted);
      const excused = e.dutyLeavesGranted + e.exemptedLectures;
      rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, e.lecturesAttended, offering.lecturesConducted, excused, `${pct}%`]));
    }
  }

  return [header, ...rows].join("\n");
}

export async function exportFacultyMarksCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,CIE Marks";
  const rows: string[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, e.cieMarks ?? "N/A"]));
    }
  }

  return [header, ...rows].join("\n");
}

export async function exportDefaultersCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,Attendance%,CIE Marks,Risk";
  const rows: string[] = [];

  const thresholds = await getThresholds();

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const pct = attendancePercent(e, offering.lecturesConducted);
      const marks = cieScore(e);
      const status = riskStatus(pct, marks, thresholds);
      if (status !== "safe") {
        const risk = status.toUpperCase();
        rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, `${pct}%`, marks ?? "Not entered", risk]));
      }
    }
  }

  if (rows.length === 0) return [header, "No defaulters found"].join("\n");
  return [header, ...rows].join("\n");
}


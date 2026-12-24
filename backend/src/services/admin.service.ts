import prisma from "../config/prisma";
import bcrypt from "bcrypt";
import { csvRow } from "../lib/csv";
import { httpError } from "../lib/http-error";
import { attendancePercent, normalizeCie, riskStatus, summarizeStudent } from "../lib/risk";
import { getThresholds } from "./config.service";
import { markPredictionsStale } from "./prediction-cache.service";

const USER_ROLES = ["STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"];

/** Returns null for institution-wide admins, otherwise the only department they may manage. */
async function getDepartmentScope(requestingUserId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: requestingUserId },
    include: { facultyProfile: { select: { adminRole: true } } },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  const isSuper = user.role === "SUPER_ADMIN" || user.facultyProfile?.adminRole === "SUPER_ADMIN";
  return isSuper ? null : user.departmentId;
}

function assertInScope(scope: string | null, departmentId: string | undefined) {
  if (scope !== null && departmentId !== scope) {
    throw httpError(403, "You can only manage your own department");
  }
}

function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw httpError(400, `${field} is required`);
}

// ─── Existing Read Operations (kept) ─────────────────────────

/**
 * Returns institution-wide stats for the admin dashboard.
 */
export async function getAdminDashboard() {
  const [userCount, studentCount, facultyCount, deptCount, students, thresholds] =
    await Promise.all([
      prisma.user.count(),
      prisma.studentProfile.count(),
      prisma.facultyProfile.count(),
      prisma.department.count(),
      prisma.studentProfile.findMany({
        where: { courseEnrollments: { some: {} } },
        select: { currentSemester: true, courseEnrollments: { include: { offering: true } } },
      }),
      getThresholds(),
    ]);

  // Compute risk distribution
  const counts = { safe: 0, warning: 0, critical: 0 };
  for (const s of students) {
    counts[summarizeStudent(s.courseEnrollments, s.currentSemester, thresholds).status]++;
  }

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
  const departments = await prisma.department.findMany({
    include: {
      users: { select: { id: true, role: true } },
      courses: { select: { id: true, courseCode: true, name: true } },
    },
  });

  return departments.map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    isFirstYear: d.isFirstYear,
    studentCount: d.users.filter((u) => u.role === "STUDENT").length,
    facultyCount: d.users.filter((u) => u.role === "FACULTY").length,
    courseCount: d.courses.length,
  }));
}

/**
 * Returns all users with search and role filter.
 * Dept admins only see their department users.
 */
export async function getUsers(search?: string, role?: string, requestingUserId?: string) {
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

  const users = await prisma.user.findMany({
    where,
    include: {
      department: true,
      studentProfile: { select: { prnNumber: true, currentSemester: true, division: true, mentorId: true } },
      facultyProfile: { select: { id: true, designation: true, adminRole: true, classCoordinatorFor: true } },
    },
    orderBy: { name: "asc" },
  });

  return users.map((u) => ({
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
  }));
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
    if (data.currentSemester) {
      studentUpdate.currentSemester = data.currentSemester;
      studentUpdate.mlUpdatedAt = null; // other courses now count, so recalculate the prediction
    }
    if (data.division) studentUpdate.division = data.division;
    await prisma.studentProfile.update({
      where: { userId },
      data: studentUpdate,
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
 * Delete (deactivate) a user.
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

  const scope = await getDepartmentScope(deletedByUserId);
  assertInScope(scope, user.departmentId);
  if (scope !== null && user.role === "SUPER_ADMIN") {
    throw httpError(403, "Only a super admin can delete super admin accounts");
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
    prisma.auditLog.deleteMany({ where: { userId } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

  // Audit log (using the admin's own ID since we deleted the user's logs)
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

/**
 * Get leadership dashboard data — cross-department analytics.
 */
export async function getLeadershipData() {
  const thresholds = await getThresholds();
  const departments = await prisma.department.findMany({
    include: {
      users: {
        where: { role: "STUDENT" },
        include: {
          studentProfile: {
            include: {
              courseEnrollments: {
                include: { offering: true },
              },
            },
          },
        },
      },
    },
  });

  const deptData = departments.map((dept) => {
    const riskDistribution = { safe: 0, warning: 0, critical: 0 };
    let totalAttendance = 0, totalMarks = 0, studentCount = 0;

    for (const user of dept.users) {
      if (!user.studentProfile) continue;
      const enrollments = user.studentProfile.courseEnrollments;
      if (enrollments.length === 0) continue;

      studentCount++;
      const summary = summarizeStudent(enrollments, user.studentProfile.currentSemester, thresholds);
      totalAttendance += summary.attendance;
      totalMarks += summary.marks;
      riskDistribution[summary.status]++;
    }

    return {
      id: dept.id,
      code: dept.code,
      name: dept.name,
      studentCount,
      avgAttendance: studentCount > 0 ? Math.round(totalAttendance / studentCount) : 0,
      avgMarks: studentCount > 0 ? Math.round(totalMarks / studentCount) : 0,
      riskDistribution,
    };
  });

  return {
    departments: deptData,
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
}) {
  const where: any = {};
  if (options.action && options.action !== "all") {
    where.action = options.action;
  }
  if (options.search) {
    where.OR = [
      { action: { contains: options.search, mode: "insensitive" } },
      { entityType: { contains: options.search, mode: "insensitive" } },
      { details: { contains: options.search, mode: "insensitive" } },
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

/**
 * Save system thresholds.
 */
export async function saveThresholds(data: {
  attendance_threshold?: number;
  marks_threshold?: number;
}, userId: string) {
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
  await prisma.$transaction([
    prisma.cIEAssessment.deleteMany({ where: { enrollment: { offering: { courseId } } } }),
    prisma.courseEnrollment.deleteMany({ where: { offering: { courseId } } }),
    prisma.courseOffering.deleteMany({ where: { courseId } }),
    prisma.course.delete({ where: { id: courseId } }),
  ]);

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

// ─── Alerts Engine ────────────────────────────────────────────

/**
 * Auto-generate alerts from live attendance/marks data.
 * Returns students below threshold as alert records.
 */
export async function getAlerts() {
  const [thresholds, enrollments] = await Promise.all([
    getThresholds(),
    prisma.courseEnrollment.findMany({
      include: {
        student: { include: { user: { select: { id: true, name: true } }, courseEnrollments: { include: { offering: { include: { course: true } } } } } },
        offering: { include: { course: true, faculty: { include: { user: { select: { name: true } } } } } },
      },
    }),
  ]);

  const attThreshold = thresholds.attendance_threshold;
  const marksThreshold = thresholds.marks_threshold;

  const alerts: any[] = [];
  const seen = new Set<string>();

  for (const e of enrollments) {
    const attPct = attendancePercent(e, e.offering?.lecturesConducted);
    const marks = normalizeCie(e.cieMarks);
    const studentName = e.student?.user?.name || "Unknown";
    const courseName = e.offering?.course?.name || "Unknown";
    const faculty = e.offering?.faculty?.user?.name || "Unknown";

    if (attPct < attThreshold) {
      const key = `att-${e.studentId}-${e.offeringId}`;
      if (!seen.has(key)) {
        seen.add(key);
        alerts.push({
          id: key,
          type: riskStatus(attPct, 100, thresholds),
          category: "attendance",
          title: `Low Attendance — ${studentName}`,
          message: `${studentName}'s attendance in ${courseName} is ${attPct}% (threshold: ${attThreshold}%). Faculty: ${faculty}`,
          student: { id: e.student?.user?.id, name: studentName },
          course: courseName,
          value: attPct,
          threshold: attThreshold,
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (marks > 0 && marks < marksThreshold) {
      const key = `marks-${e.studentId}-${e.offeringId}`;
      if (!seen.has(key)) {
        seen.add(key);
        alerts.push({
          id: key,
          type: riskStatus(100, marks, thresholds),
          category: "marks",
          title: `Low CIE Marks — ${studentName}`,
          message: `${studentName}'s CIE marks in ${courseName} are ${marks} (threshold: ${marksThreshold}). Faculty: ${faculty}`,
          student: { id: e.student?.user?.id, name: studentName },
          course: courseName,
          value: marks,
          threshold: marksThreshold,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  // Sort: critical first, then warning
  return alerts.sort((a, b) => Number(b.type === "critical") - Number(a.type === "critical"));
}

// ─── Assignments Engine ───────────────────────────────────────

export async function assignMentor(studentUserId: string, mentorUserId: string, adminUserId: string) {
  const mentorProfile = await prisma.facultyProfile.findUnique({ where: { userId: mentorUserId } });
  if (!mentorProfile) throw Object.assign(new Error("Faculty not found"), { statusCode: 404 });

  const studentProfile = await prisma.studentProfile.findUnique({ where: { userId: studentUserId } });
  if (!studentProfile) throw Object.assign(new Error("Student not found"), { statusCode: 404 });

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
  const facultyProfile = await prisma.facultyProfile.findUnique({ where: { userId: facultyUserId } });
  if (!facultyProfile) throw Object.assign(new Error("Faculty not found"), { statusCode: 404 });

  const dept = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!dept) throw Object.assign(new Error("Department not found"), { statusCode: 404 });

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

/**
 * Get divisions for a department (from the divisions array on Department).
 * Also returns student counts per division.
 */
export async function getDivisions(departmentCode: string, semester?: number) {
  const dept = await prisma.department.findUnique({ where: { code: departmentCode } });
  if (!dept) throw Object.assign(new Error("Department not found"), { statusCode: 404 });

  // Get actual divisions from student profiles (for counts)
  const semFilter = semester ? { currentSemester: semester } : {};
  const divGroups = await prisma.studentProfile.groupBy({
    by: ["division"],
    where: { coreBranchCode: departmentCode, ...semFilter },
    _count: { id: true },
    orderBy: { division: "asc" },
  });

  return {
    departmentCode: dept.code,
    departmentName: dept.name,
    divisions: dept.divisions,
    divisionStats: divGroups.map(d => ({
      division: d.division,
      studentCount: d._count.id,
    })),
  };
}

/**
 * Update the divisions array for a department.
 */
export async function updateDivisions(departmentId: string, divisions: string[], userId: string) {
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

/**
 * Get all batches for a department/division/semester.
 */
export async function getBatches(departmentCode: string, semester?: number, division?: string) {
  const where: any = { departmentCode };
  if (semester) where.semester = semester;
  if (division) where.division = division;

  const batches = await prisma.batch.findMany({
    where,
    include: {
      mentor: {
        include: { user: { select: { id: true, name: true } } },
      },
    },
    orderBy: [{ division: "asc" }, { name: "asc" }],
  });

  // Count students per batch
  const result = [];
  for (const batch of batches) {
    const studentCount = await prisma.studentProfile.count({
      where: {
        coreBranchCode: departmentCode,
        division: batch.division,
        currentSemester: batch.semester,
        batchNumber: batch.name.charCodeAt(0) - 64, // 'A2' is batch 1 of division 2
      },
    });

    result.push({
      id: batch.id,
      name: batch.name,
      division: batch.division,
      departmentCode: batch.departmentCode,
      semester: batch.semester,
      capacity: batch.capacity,
      studentCount,
      mentor: batch.mentor
        ? { id: batch.mentor.userId, name: batch.mentor.user.name, profileId: batch.mentor.id }
        : null,
    });
  }

  return result;
}

/**
 * Auto-create batches for a division.
 * Splits students alphabetically into groups of batchSize (default 20).
 * Batch naming: A{divNum}, B{divNum}, C{divNum}
 */
export async function autoCreateBatches(
  departmentCode: string,
  semester: number,
  division: string,
  batchSize: number = 20,
  userId: string
) {
  // Get students in this division, sorted alphabetically
  const students = await prisma.studentProfile.findMany({
    where: { coreBranchCode: departmentCode, currentSemester: semester, division },
    include: { user: { select: { name: true } } },
    orderBy: { user: { name: "asc" } },
  });

  if (students.length === 0) {
    throw Object.assign(new Error("No students found in this division"), { statusCode: 400 });
  }

  // Extract division number for batch naming (SE-1 → 1, SE-12 → 12)
  const divNum = division.replace(/[^0-9]/g, "") || "1";
  const batchCount = Math.ceil(students.length / batchSize);
  const batchLetters = ["A", "B", "C", "D", "E", "F"];

  const createdBatches = [];

  for (let i = 0; i < batchCount; i++) {
    const batchName = `${batchLetters[i] || String.fromCharCode(65 + i)}${divNum}`;
    const batchStudents = students.slice(i * batchSize, (i + 1) * batchSize);

    // Create or get batch
    const batch = await prisma.batch.upsert({
      where: {
        departmentCode_semester_division_name: {
          departmentCode,
          semester,
          division,
          name: batchName,
        },
      },
      update: {},
      create: {
        name: batchName,
        division,
        departmentCode,
        semester,
        capacity: batchSize,
      },
    });

    // Assign students to this batch
    await prisma.studentProfile.updateMany({
      where: { id: { in: batchStudents.map(s => s.id) } },
      data: { batchNumber: i + 1 },
    });

    createdBatches.push({
      id: batch.id,
      name: batchName,
      studentCount: batchStudents.length,
      students: batchStudents.map(s => s.user.name),
    });
  }

  await prisma.auditLog.create({
    data: {
      action: "BATCHES_AUTO_CREATED",
      entityType: "Batch",
      entityId: departmentCode,
      userId,
      details: JSON.stringify({ departmentCode, semester, division, batchCount, batchSize }),
    },
  });

  return { division, batchCount: createdBatches.length, batches: createdBatches };
}

/**
 * Assign a mentor to a batch. Cascades: updates ALL students in that batch.
 */
export async function assignBatchMentor(
  batchId: string,
  mentorUserId: string,
  adminUserId: string
) {
  const mentorProfile = await prisma.facultyProfile.findUnique({ where: { userId: mentorUserId } });
  if (!mentorProfile) throw Object.assign(new Error("Faculty not found"), { statusCode: 404 });

  const batch = await prisma.batch.findUnique({ where: { id: batchId } });
  if (!batch) throw Object.assign(new Error("Batch not found"), { statusCode: 404 });

  // Update the batch's mentor
  await prisma.batch.update({
    where: { id: batchId },
    data: { mentorId: mentorProfile.id },
  });

  // Cascade: update ALL students in this batch
  const batchIndex = batch.name.charCodeAt(0) - 64; // 'A'=1, 'B'=2, 'C'=3
  const updated = await prisma.studentProfile.updateMany({
    where: {
      coreBranchCode: batch.departmentCode,
      division: batch.division,
      currentSemester: batch.semester,
      batchNumber: batchIndex,
    },
    data: { mentorId: mentorProfile.id },
  });

  await prisma.auditLog.create({
    data: {
      action: "BATCH_MENTOR_ASSIGNED",
      entityType: "Batch",
      entityId: batchId,
      userId: adminUserId,
      details: JSON.stringify({
        batchName: batch.name,
        division: batch.division,
        mentorUserId,
        studentsUpdated: updated.count,
      }),
    },
  });

  return {
    message: `Mentor assigned to batch ${batch.name}. ${updated.count} students updated.`,
    studentsUpdated: updated.count,
  };
}

/**
 * Assign a student to a specific batch. Auto-inherits mentor + auto-enrolls in courses.
 */
export async function assignStudentToBatch(
  studentUserId: string,
  batchId: string,
  adminUserId: string
) {
  const student = await prisma.studentProfile.findUnique({ where: { userId: studentUserId } });
  if (!student) throw Object.assign(new Error("Student not found"), { statusCode: 404 });

  const batch = await prisma.batch.findUnique({ where: { id: batchId } });
  if (!batch) throw Object.assign(new Error("Batch not found"), { statusCode: 404 });

  const batchIndex = batch.name.charCodeAt(0) - 64; // 'A'=1, 'B'=2, 'C'=3

  // 1. Update student's division, batch, and mentor
  await prisma.studentProfile.update({
    where: { userId: studentUserId },
    data: {
      division: batch.division,
      batchNumber: batchIndex,
      mentorId: batch.mentorId, // Auto-inherit batch's mentor
    },
  });

  // 2. Auto-enroll in all courses for this division
  const offerings = await prisma.courseOffering.findMany({
    where: {
      divisionTarget: batch.division,
      semester: batch.semester,
    },
  });

  let enrolled = 0;
  for (const offering of offerings) {
    try {
      await prisma.courseEnrollment.upsert({
        where: {
          studentId_offeringId: {
            studentId: student.id,
            offeringId: offering.id,
          },
        },
        create: { studentId: student.id, offeringId: offering.id },
        update: {},
      });
      enrolled++;
    } catch { /* skip duplicates */ }
  }

  await prisma.auditLog.create({
    data: {
      action: "STUDENT_BATCH_ASSIGNED",
      entityType: "StudentProfile",
      entityId: student.id,
      userId: adminUserId,
      details: JSON.stringify({
        batchName: batch.name,
        division: batch.division,
        mentorInherited: !!batch.mentorId,
        coursesEnrolled: enrolled,
      }),
    },
  });

  return {
    message: `Student assigned to batch ${batch.name}`,
    division: batch.division,
    batchNumber: batchIndex,
    mentorInherited: !!batch.mentorId,
    coursesEnrolled: enrolled,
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
        include: {
          course: true,
          enrollments: {
            include: {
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
      const marks = normalizeCie(e.cieMarks);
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
      if (marks > 0 && marks < thresholds.marks_threshold) {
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

// ─── Faculty Profile & Action Log ────────────────────────────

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

export async function getStudentActionLog(studentUserId: string) {
  const logs = await prisma.auditLog.findMany({
    where: {
      entityType: "StudentCounselling",
      entityId: studentUserId,
    },
    include: {
      user: { select: { name: true, role: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return logs.map((l) => ({
    id: l.id,
    action: l.action,
    details: l.details ? JSON.parse(l.details) : null,
    user: l.user,
    createdAt: l.createdAt,
  }));
}

export async function addStudentActionLog(studentUserId: string, facultyUserId: string, data: {
  action: string;
  notes: string;
  followUpDate?: string;
}) {
  const log = await prisma.auditLog.create({
    data: {
      action: data.action,
      entityType: "StudentCounselling",
      entityId: studentUserId,
      userId: facultyUserId,
      details: JSON.stringify({ notes: data.notes, followUpDate: data.followUpDate }),
    },
  });

  return { id: log.id, action: log.action, createdAt: log.createdAt };
}

// ─── Faculty Export CSVs ──────────────────────────────────────

export async function exportFacultyAttendanceCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        include: {
          course: true,
          enrollments: {
            include: {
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
        include: {
          course: true,
          enrollments: {
            include: {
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
        include: {
          course: true,
          enrollments: {
            include: {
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
      const marks = normalizeCie(e.cieMarks);
      const status = riskStatus(pct, marks, thresholds);
      if (status !== "safe") {
        const risk = status.toUpperCase();
        rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, `${pct}%`, marks, risk]));
      }
    }
  }

  if (rows.length === 0) return [header, "No defaulters found"].join("\n");
  return [header, ...rows].join("\n");
}

/**
 * Returns a mock report history using generated events.
 */
export async function getReports() {
  const logs = await prisma.auditLog.findMany({
    where: { action: "REPORT_GENERATED" },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return logs.map((l) => {
    const details = l.details ? JSON.parse(l.details as string) : {};
    return {
      id: l.id,
      title: details.title || "Admin Report",
      type: details.type || "SUMMARY",
      date: l.createdAt,
      generatedBy: l.user.name,
      status: "COMPLETED",
      fileSize: Math.floor(Math.random() * 500 + 100) + " KB",
    };
  });
}

/**
 * Generates a mock summary report and saves an audit log representing it.
 */
export async function generateReport({ userId, type }: { userId: string, type: string }) {
  await new Promise((r) => setTimeout(r, 2000)); // Simulate generation
  const title = `Campus Wide Summary Report - ${new Date().toISOString().split("T")[0]}`;
  
  const log = await prisma.auditLog.create({
    data: {
      action: "REPORT_GENERATED",
      entityType: "Report",
      entityId: "generated-" + Date.now(),
      userId,
      details: JSON.stringify({ title, type }),
    },
    include: { user: { select: { name: true } } },
  });

  return {
    id: log.id,
    title,
    type,
    date: log.createdAt,
    generatedBy: log.user.name,
    status: "COMPLETED",
    fileSize: "2.4 MB",
  };
}

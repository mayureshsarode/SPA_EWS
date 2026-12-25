import prisma from "../config/prisma";
import bcrypt from "bcrypt";
import { csvRow } from "../lib/csv";
import { httpError } from "../lib/http-error";
import { assertStrongPassword } from "../lib/login-guard";
import { recheckAccount } from "../middleware/auth";
import { getDepartmentScope, staffRole } from "./access.service";
import { assertInScope, requireText } from "./admin-access";
import { refreshStudents } from "./semester-record.service";

const USER_ROLES = ["STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"];

export const USERS_PER_PAGE = 50;

/** A department admin looks after students and teachers, not other admins. */
function assertPerson(role: string) {
  if (role === "ADMIN" || role === "SUPER_ADMIN") throw httpError(403, "Only a super admin can manage admin accounts");
}

/**
 * Returns one page of users with search and role filter, or all of them when no page is given.
 * Dept admins only see their department users.
 */
export async function getUsers(search?: string, role?: string, requestingUserId?: string, page?: number) {
  const where: any = { department: { active: true } };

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
    staffRole: staffRole(u),
    studentProfile: u.studentProfile || null,
    facultyProfile: u.facultyProfile || null,
    createdAt: u.createdAt,
    active: !u.deactivatedAt,
  })) };
}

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
  if (role === "STUDENT") {
    requireText(data.prnNumber, "prnNumber");
    requireText(data.division, "division");
    if (!Number.isInteger(data.currentSemester) || data.currentSemester! < 1 || data.currentSemester! > 8) {
      throw httpError(400, "currentSemester must be from 1 to 8");
    }
  }

  const scope = await getDepartmentScope(createdByUserId);
  assertInScope(scope, data.departmentId);
  if (scope !== null) assertPerson(role);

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
            currentSemester: data.currentSemester!,
            division: data.division!.trim(),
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
  if (scope !== null) assertPerson(user.role);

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
  if (scope !== null) assertPerson(user.role);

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

export async function exportUsersCSV(requestingUserId: string): Promise<string> {
  const scope = await getDepartmentScope(requestingUserId);
  const users = await prisma.user.findMany({
    where: { department: { active: true }, ...(scope !== null && { departmentId: scope }) },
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

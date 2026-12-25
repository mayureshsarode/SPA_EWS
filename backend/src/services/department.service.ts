import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { recheckAccount } from "../middleware/auth";
import { getDepartmentScope } from "./access.service";
import { assertWholeCollege, managedDepartment, requireText, teacherOf } from "./admin-access";

/**
 * Returns the departments this admin manages, with their numbers. Hidden ones only on request.
 */
export async function getDepartments(userId: string, withHidden = false) {
  const scope = await getDepartmentScope(userId);
  const [departments, users, hods] = await Promise.all([
    prisma.department.findMany({
      where: { ...(scope && { id: scope }), ...(!withHidden && { active: true }) },
      include: { _count: { select: { courses: true } } },
      orderBy: [{ isFirstYear: "desc" }, { name: "asc" }],
    }),
    prisma.user.groupBy({ by: ["departmentId", "role"], where: { deactivatedAt: null }, _count: { id: true } }),
    prisma.user.findMany({
      where: { role: "FACULTY", deactivatedAt: null, facultyProfile: { adminRole: { not: "NONE" } } },
      select: { id: true, name: true, departmentId: true },
    }),
  ]);
  const count = (departmentId: string, role: string) =>
    users.find((u) => u.departmentId === departmentId && u.role === role)?._count.id ?? 0;

  return departments.map((d) => ({
    id: d.id,
    code: d.code,
    name: d.name,
    isFirstYear: d.isFirstYear,
    active: d.active,
    hod: hods.filter((h) => h.departmentId === d.id).map(({ id, name }) => ({ id, name }))[0] ?? null,
    studentCount: count(d.id, "STUDENT"),
    facultyCount: count(d.id, "FACULTY"),
    courseCount: d._count.courses,
  }));
}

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

/** Hides a department everywhere, or shows it again. All its records stay. */
export async function setDepartmentActive(deptId: string, active: unknown, userId: string) {
  if (typeof active !== "boolean") throw httpError(400, "active must be true or false");
  const department = await managedDepartment({ id: deptId }, userId);
  await prisma.$transaction([
    prisma.department.update({ where: { id: deptId }, data: { active } }),
    prisma.auditLog.create({
      data: {
        action: active ? "DEPARTMENT_SHOWN" : "DEPARTMENT_HIDDEN",
        entityType: "Department",
        entityId: deptId,
        userId,
        details: JSON.stringify({ name: department.name }),
      },
    }),
  ]);
  recheckAccount(); // its people are signed out at once
  return { message: `${department.name} is ${active ? "shown again" : "hidden"}` };
}

/** A department has one HOD. The previous one becomes an ordinary teacher. */
export async function setHod(deptId: string, facultyUserId: string, userId: string) {
  const department = await managedDepartment({ id: deptId }, userId);
  requireText(facultyUserId, "facultyUserId");
  const teacher = await teacherOf(deptId, facultyUserId);
  await prisma.$transaction([
    prisma.facultyProfile.updateMany({ where: { user: { departmentId: deptId } }, data: { adminRole: "NONE" } }),
    prisma.facultyProfile.update({
      where: { id: teacher.id },
      data: { adminRole: department.isFirstYear ? "FY_ADMIN" : "DEPARTMENT_ADMIN" },
    }),
    prisma.auditLog.create({
      data: {
        action: "HOD_CHANGED",
        entityType: "Department",
        entityId: deptId,
        userId,
        details: JSON.stringify({ department: department.name, hod: teacher.user.name }),
      },
    }),
  ]);
  recheckAccount();
  return { message: `${teacher.user.name} is now HOD of ${department.name}` };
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

// First-year students belong to the FY department whatever branch they will join, so batches
// are matched on the student's department and not on coreBranchCode.

/**
 * Get divisions for a department (from the divisions array on Department).
 * Also returns student counts per division.
 */
export async function getDivisions(departmentCode: string, semester: number | undefined, adminUserId: string) {
  const dept = await managedDepartment({ code: departmentCode }, adminUserId);
  const students = { user: { departmentId: dept.id, deactivatedAt: null }, ...(semester && { currentSemester: semester }) };
  const [divGroups, coordinators] = await Promise.all([
    prisma.studentProfile.groupBy({
      by: ["division", "currentSemester"],
      where: students,
      _count: { id: true, mentorId: true, batchNumber: true },
      orderBy: [{ currentSemester: "asc" }, { division: "asc" }],
    }),
    prisma.divisionCoordinator.findMany({
      where: { departmentCode },
      include: { faculty: { select: { user: { select: { id: true, name: true } } } } },
    }),
  ]);

  return {
    departmentCode: dept.code,
    departmentName: dept.name,
    divisions: dept.divisions,
    divisionStats: divGroups.map((d) => ({
      division: d.division,
      semester: d.currentSemester,
      studentCount: d._count.id,
      withoutMentor: d._count.id - d._count.mentorId,
      withoutBatch: d._count.id - d._count.batchNumber,
      coordinator: coordinators.find((c) => c.semester === d.currentSemester && c.division === d.division)?.faculty.user ?? null,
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

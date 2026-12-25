import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { assertWholeCollege, managedDepartment, requireText } from "./admin-access";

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

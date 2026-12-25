import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { getDepartmentScope } from "./access.service";

export function assertInScope(scope: string | null, departmentId: string | undefined) {
  if (scope !== null && departmentId !== scope) {
    throw httpError(403, "You can only manage your own department");
  }
}

/** For changes that affect the whole college. */
export async function assertWholeCollege(userId: string) {
  if ((await getDepartmentScope(userId)) !== null) throw httpError(403, "Only a super admin can do this");
}

/** Finds a department and checks that this admin may manage it. */
export async function managedDepartment(where: { id: string } | { code: string }, userId: string) {
  if (Object.values(where).some((v) => typeof v !== "string")) throw httpError(400, "A department is required");
  const [department, scope] = await Promise.all([
    prisma.department.findUnique({ where: where as { id: string } }),
    getDepartmentScope(userId),
  ]);
  if (!department) throw httpError(404, "Department not found");
  assertInScope(scope, department.id);
  return department;
}

export function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw httpError(400, `${field} is required`);
}

/** Finds a teacher who can be given a duty. Mentors, coordinators and HODs come from the department itself. */
export async function teacherOf(departmentId: string, userId: string) {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId },
    include: { user: { select: { deactivatedAt: true, name: true, departmentId: true } } },
  });
  if (!profile) throw httpError(404, "Faculty not found");
  if (profile.user.deactivatedAt) throw httpError(400, `${profile.user.name} is deactivated`);
  if (profile.user.departmentId !== departmentId) throw httpError(400, `${profile.user.name} is in another department`);
  return profile;
}

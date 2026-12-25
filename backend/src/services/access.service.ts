import { Prisma } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";

/** Selects people who are not deactivated and whose department is not hidden. */
export const ACTIVE_USER = { deactivatedAt: null, department: { active: true } } as const;
export const ACTIVE_STUDENT = { user: ACTIVE_USER } as const;

export type StaffRole = "SUPER_ADMIN" | "DEPARTMENT_ADMIN" | "HOD" | "TEACHER";

/** What a member of staff may do. An HOD is a teacher with an admin level in the faculty profile. */
export function staffRole(user: { role: string; facultyProfile: { adminRole: string } | null }): StaffRole | null {
  if (user.role === "STUDENT") return null;
  if (user.role === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (user.role === "ADMIN") return "DEPARTMENT_ADMIN";
  return (user.facultyProfile?.adminRole ?? "NONE") === "NONE" ? "TEACHER" : "HOD";
}

export async function getStaffRole(userId: string): Promise<StaffRole | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, facultyProfile: { select: { adminRole: true } } },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  return staffRole(user);
}

/** Returns null for the super admin, otherwise the only department this user may manage. */
export async function getDepartmentScope(requestingUserId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: requestingUserId },
    select: { role: true, departmentId: true },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  return user.role === "SUPER_ADMIN" ? null : user.departmentId;
}

/**
 * Selects a teacher's classes that are running now: those with a student who is in that semester,
 * and those without students yet. Classes of past semesters stay stored but are not listed.
 */
export async function currentOfferings(facultyUserId: string): Promise<Prisma.CourseOfferingWhereInput> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT o.id FROM "CourseOffering" o
    JOIN "FacultyProfile" f ON f.id = o."facultyId"
    WHERE f."userId" = ${facultyUserId} AND (
      NOT EXISTS (SELECT 1 FROM "CourseEnrollment" e WHERE e."offeringId" = o.id)
      OR EXISTS (
        SELECT 1 FROM "CourseEnrollment" e JOIN "StudentProfile" s ON s.id = e."studentId"
        WHERE e."offeringId" = o.id AND s."currentSemester" = o.semester
      )
    )`;
  return { id: { in: rows.map((r) => r.id) } };
}

/**
 * The students this member of staff may open: their mentees, the students they teach, the
 * divisions they coordinate, and for an HOD or admin, the whole department.
 */
export async function visibleStudents(userId: string): Promise<Prisma.StudentProfileWhereInput> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { facultyProfile: { include: { classCoordinatorFor: true } } },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  const faculty = user.facultyProfile;
  const role = staffRole(user);
  const shown = { user: { department: { active: true } } };
  if (role === "SUPER_ADMIN") return shown;

  const allowed: Prisma.StudentProfileWhereInput[] = [];
  if (role === "DEPARTMENT_ADMIN" || role === "HOD") {
    allowed.push({ user: { departmentId: user.departmentId } });
  }
  if (faculty) {
    allowed.push(
      { mentorId: faculty.id },
      { courseEnrollments: { some: { offering: { facultyId: faculty.id } } } },
      ...faculty.classCoordinatorFor.map((c) => ({
        division: c.division,
        currentSemester: c.semester,
        user: { department: { code: c.departmentCode } },
      }))
    );
  }
  return { AND: [shown, { OR: allowed }] }; // an empty list matches nobody
}

export async function canViewStudent(userId: string, studentUserId: string): Promise<boolean> {
  const where = await visibleStudents(userId);
  return (await prisma.studentProfile.count({ where: { AND: [{ userId: studentUserId }, where] } })) > 0;
}

/** Guards every /students/:id route used by staff. */
export async function requireStudentAccess(req: Request, _res: Response, next: NextFunction) {
  const studentUserId = req.params.id as string;
  if (!(await canViewStudent(req.user!.userId, studentUserId))) {
    const exists = await prisma.studentProfile.count({ where: { userId: studentUserId } });
    throw exists
      ? httpError(403, "Only the student's mentor, class coordinator, teachers and HOD can open this profile")
      : httpError(404, "Student not found");
  }
  next();
}

/**
 * Follow-ups, personal details, predictions and the progress report are for the people who look
 * after the student: the mentor, the HOD and the super admin. Others see attendance and marks only.
 */
export async function hasFullAccess(userId: string, studentUserId: string): Promise<boolean> {
  const [user, student] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, departmentId: true, facultyProfile: { select: { id: true, adminRole: true } } },
    }),
    prisma.studentProfile.findUnique({
      where: { userId: studentUserId },
      select: { mentorId: true, user: { select: { departmentId: true, department: { select: { active: true } } } } },
    }),
  ]);
  if (!user || !student?.user.department.active) return false;
  const role = staffRole(user);
  return (
    role === "SUPER_ADMIN" ||
    (role === "HOD" && user.departmentId === student.user.departmentId) ||
    (!!user.facultyProfile && user.facultyProfile.id === student.mentorId)
  );
}

export async function requireFullAccess(req: Request, _res: Response, next: NextFunction) {
  if (!(await hasFullAccess(req.user!.userId, req.params.id as string))) {
    throw httpError(403, "Only the student's mentor and HOD can see this");
  }
  next();
}

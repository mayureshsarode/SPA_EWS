import { Prisma } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";

/** Selects students whose account is not deactivated. */
export const ACTIVE_STUDENT = { user: { deactivatedAt: null } } as const;

/** Returns null for institution-wide admins, otherwise the only department they may manage. */
export async function getDepartmentScope(requestingUserId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: requestingUserId },
    include: { facultyProfile: { select: { adminRole: true } } },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  const isSuper = user.role === "SUPER_ADMIN" || user.facultyProfile?.adminRole === "SUPER_ADMIN";
  return isSuper ? null : user.departmentId;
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
 * The students whose full profile this member of staff may see: their mentees, the students they
 * teach, the divisions they coordinate, and for an HOD or admin, the whole department.
 */
export async function visibleStudents(userId: string): Promise<Prisma.StudentProfileWhereInput> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { facultyProfile: { include: { classCoordinatorFor: true } } },
  });
  if (!user) throw httpError(401, "Account no longer exists");
  const faculty = user.facultyProfile;
  const adminRole = faculty?.adminRole ?? "NONE";

  if (user.role === "SUPER_ADMIN" || adminRole === "SUPER_ADMIN") return {};

  const allowed: Prisma.StudentProfileWhereInput[] = [];
  if (user.role === "ADMIN" || adminRole !== "NONE") {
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
  return { OR: allowed }; // an empty list matches nobody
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

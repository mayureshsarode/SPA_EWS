import prisma from "../config/prisma";
import { csvRow } from "../lib/csv";
import { httpError } from "../lib/http-error";
import { getDepartmentScope } from "./access.service";
import { assertInScope, requireText } from "./admin-access";
import { refreshStudents } from "./semester-record.service";

/**
 * Returns all courses with offering details.
 * Dept admins only see their department courses.
 */
export async function getCourses(requestingUserId?: string) {
  const where: any = { department: { active: true } };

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

export async function exportCoursesCSV(requestingUserId: string): Promise<string> {
  const scope = await getDepartmentScope(requestingUserId);
  const courses = await prisma.course.findMany({
    where: { department: { active: true }, ...(scope !== null && { departmentId: scope }) },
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

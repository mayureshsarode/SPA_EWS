import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { managedDepartment, requireText, teacherOf } from "./admin-access";
import { refreshStudents } from "./semester-record.service";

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
  const department = await managedDepartment({ code: departmentCode }, userId);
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

  // A mentor from another department is not carried over to the students
  const outsiders = await prisma.batch.findMany({
    where: { ...where, mentor: { user: { departmentId: { not: department.id } } } },
    select: { id: true },
  });

  const batches = await prisma.$transaction(async (tx) => {
    await tx.batch.updateMany({ where: { id: { in: outsiders.map((b) => b.id) } }, data: { mentorId: null } });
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
  const department = await managedDepartment({ code: batch.departmentCode }, adminUserId);
  return { batch, department };
}

/**
 * Assign a mentor to a batch. Cascades: updates ALL students in that batch.
 */
export async function assignBatchMentor(batchId: string, mentorUserId: string, adminUserId: string) {
  const { batch, department } = await managedBatch(batchId, adminUserId);
  requireText(mentorUserId, "mentorUserId");
  const mentorProfile = await teacherOf(department.id, mentorUserId);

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

const BATCH_SIZE = 20;

/**
 * Gives every batch of a semester a mentor from the department's own teachers, as evenly as possible.
 * Divisions without batches are divided first. A batch that already has such a mentor keeps them.
 */
export async function shareMentors(departmentCode: string, semester: number, userId: string) {
  const department = await managedDepartment({ code: departmentCode }, userId);
  if (!Number.isInteger(semester)) throw httpError(400, "semester must be a whole number");
  const students = { user: { departmentId: department.id, deactivatedAt: null }, currentSemester: semester };

  const [divisions, batched] = await Promise.all([
    prisma.studentProfile.groupBy({ by: ["division"], where: students, orderBy: { division: "asc" } }),
    prisma.batch.groupBy({ by: ["division"], where: { departmentCode, semester } }),
  ]);
  if (divisions.length === 0) throw httpError(400, "There are no students in this semester");
  for (const { division } of divisions) {
    if (!batched.some((b) => b.division === division)) {
      await autoCreateBatches(departmentCode, semester, division, BATCH_SIZE, userId);
    }
  }

  const [batches, teachers] = await Promise.all([
    prisma.batch.findMany({
      where: { departmentCode, semester },
      include: { mentor: { select: { user: { select: { departmentId: true, deactivatedAt: true } } } } },
      orderBy: [{ division: "asc" }, { name: "asc" }],
    }),
    prisma.facultyProfile.findMany({
      where: { adminRole: "NONE", user: { departmentId: department.id, deactivatedAt: null } },
      select: { id: true, mentorBatches: { select: { id: true, semester: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  if (teachers.length === 0) throw httpError(400, "This department has no teachers");
  const load = new Map(teachers.map((t) => [t.id, t.mentorBatches.length]));
  const waiting = batches.filter((b) => b.mentor?.user.departmentId !== department.id || b.mentor.user.deactivatedAt);
  const chosen = waiting.map((batch) => {
    const [mentorId, count] = [...load].reduce((a, b) => (b[1] < a[1] ? b : a));
    load.set(mentorId, count + 1);
    return { batch, mentorId };
  });

  await prisma.$transaction(async (tx) => {
    for (const { batch, mentorId } of chosen) {
      await tx.batch.update({ where: { id: batch.id }, data: { mentorId } });
      await tx.studentProfile.updateMany({
        where: { ...inDivision(batch), batchNumber: batchNumber(batch.name) },
        data: { mentorId },
      });
    }
    await tx.auditLog.create({
      data: {
        action: "MENTORS_SHARED_OUT",
        entityType: "Department",
        entityId: department.id,
        userId,
        details: JSON.stringify({ department: departmentCode, semester, batches: chosen.length }),
      },
    });
  }, { maxWait: 10000, timeout: 60000 });
  return { message: `${chosen.length} of ${batches.length} batches were given a mentor`, batches: batches.length, assigned: chosen.length };
}

/**
 * Moves a student to a batch: its division, its mentor and the running courses of that division.
 */
export async function assignStudentToBatch(studentUserId: string, batchId: string, adminUserId: string) {
  const { batch } = await managedBatch(batchId, adminUserId);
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

import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { CIE_TEST_MAX, cieScore } from "../lib/risk";
import { getThresholds } from "./config.service";
import { NewNotification, notify } from "./notification.service";
import { assertTeachesOffering } from "./attendance.service";
import { refreshStudents } from "./semester-record.service";

/**
 * Returns students with their marks for one CIE test, plus the cumulative total.
 */
export async function getStudentMarks(offeringId: string, cieNumber: 1 | 2 | 3, facultyUserId: string) {
  if (![1, 2, 3].includes(cieNumber)) throw httpError(400, "cieNumber must be 1, 2 or 3");
  await assertTeachesOffering(offeringId, facultyUserId);

  const offering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    include: {
      course: true,
      enrollments: {
        where: { student: { user: { deactivatedAt: null } } },
        include: {
          cieAssessments: { where: { cieNumber } },
          student: {
            include: { user: { select: { id: true, name: true } } },
          },
        },
        orderBy: { student: { user: { name: "asc" } } },
      },
    },
  });

  if (!offering) {
    throw Object.assign(new Error("Course offering not found"), { statusCode: 404 });
  }

  return {
    offering: {
      id: offering.id,
      courseCode: offering.course.courseCode,
      courseName: offering.course.name,
      semester: offering.semester,
      division: offering.divisionTarget,
    },
    cieNumber,
    maxMarks: CIE_TEST_MAX,
    students: offering.enrollments.map((e) => ({
      enrollmentId: e.id,
      studentId: e.student.userId,
      name: e.student.user.name,
      marks: e.cieAssessments[0]?.marksObtained ?? null, // null = not entered yet
      totalMarks: e.cieMarks,
    })),
  };
}

interface MarksEntry {
  enrollmentId: string;
  marks: number | null; // null = not entered; an absent student is entered as 0
}

/**
 * Saves the marks of one CIE test for a batch of students, then recalculates each
 * student's cumulative total (CourseEnrollment.cieMarks) from their stored tests.
 */
export async function saveMarks(entries: MarksEntry[], cieNumber: number, facultyUserId: string) {
  if (![1, 2, 3].includes(cieNumber)) throw httpError(400, "cieNumber must be 1, 2 or 3");
  if (!Array.isArray(entries) || entries.length === 0) {
    throw httpError(400, "entries must be a non-empty array");
  }
  const invalid = entries.some(
    (e) => !e?.enrollmentId || (e.marks !== null && (typeof e.marks !== "number" || !(e.marks >= 0 && e.marks <= CIE_TEST_MAX)))
  );
  if (invalid) {
    throw httpError(400, `Each entry needs an enrollmentId and marks between 0 and ${CIE_TEST_MAX}`);
  }

  const ids = [...new Set(entries.map((e) => e.enrollmentId))];
  const enrollments = await prisma.courseEnrollment.findMany({
    where: { id: { in: ids }, offering: { faculty: { userId: facultyUserId } } },
    include: {
      cieAssessments: true,
      offering: { include: { course: true } },
      student: { include: { user: { select: { name: true } }, mentor: { select: { userId: true } } } },
    },
  });
  if (ids.length !== entries.length) throw httpError(400, "Duplicate enrollmentId in entries");
  if (enrollments.length !== ids.length) throw httpError(403, "Some students are not in a course assigned to you");

  // A total without its per-test marks cannot be recalculated; saving would destroy it
  const totalOnly = enrollments.filter((e) => (e.cieMarks ?? 0) > 0 && e.cieAssessments.length === 0);
  if (totalOnly.length > 0) {
    throw httpError(409, `${totalOnly.length} student(s) have a CIE total without per-test marks. Nothing was saved.`);
  }

  // Set-based statements: the number of round trips does not grow with the class size
  const marks = entries.map((e) => e.marks);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "CIEAssessment" (id, "enrollmentId", "cieNumber", "maxMarks", "marksObtained")
      SELECT gen_random_uuid()::text, v.id, ${cieNumber}::int, ${CIE_TEST_MAX}::float8, v.marks
      FROM unnest(${ids}::text[], ${marks}::float8[]) AS v(id, marks)
      ON CONFLICT ("enrollmentId", "cieNumber") DO UPDATE SET "marksObtained" = EXCLUDED."marksObtained"`;
    await tx.$executeRaw`
      UPDATE "CourseEnrollment" AS e SET "cieMarks" = t.total
      FROM (
        SELECT "enrollmentId", SUM("marksObtained") AS total FROM "CIEAssessment"
        WHERE "enrollmentId" = ANY(${ids}::text[]) GROUP BY "enrollmentId"
      ) AS t
      WHERE e.id = t."enrollmentId"`;
    await refreshStudents(tx, enrollments.map((e) => e.studentId));
  }, { maxWait: 10000, timeout: 20000 });

  // Tell students about new or corrected marks, and mentors when a student drops below the limit
  const { marks_threshold: limit } = await getThresholds();
  const entered = new Map(entries.map((e) => [e.enrollmentId, e.marks]));
  const items: NewNotification[] = [];
  for (const e of enrollments) {
    const mark = entered.get(e.id) ?? null;
    const others = e.cieAssessments.filter((t) => t.cieNumber !== cieNumber);
    const previous = e.cieAssessments.find((t) => t.cieNumber === cieNumber)?.marksObtained ?? null;
    if (mark === null || mark === previous) continue;

    const before = cieScore(e);
    const now = cieScore({ cieMarks: null, cieAssessments: [...others, { marksObtained: mark }] })!;
    const course = e.offering.course.name;
    items.push({
      userId: e.student.userId,
      type: now < limit ? "warning" : "info",
      topic: "marks",
      title: `CIE ${cieNumber} marks ${previous === null ? "entered" : "corrected"}`,
      message: `${course}: ${mark} out of ${CIE_TEST_MAX}`,
      link: "/student/subjects",
    });
    if (now < limit && (before === null || before >= limit) && e.student.mentor) {
      items.push({
        userId: e.student.mentor.userId,
        type: "warning",
        topic: "marks",
        title: "Mentee CIE marks below the limit",
        message: `${e.student.user.name} is now at ${now}% in ${course}`,
        link: `/faculty/student/${e.student.userId}`,
      });
    }
  }
  await notify(items);

  return { message: "Marks saved successfully", count: entries.length };
}

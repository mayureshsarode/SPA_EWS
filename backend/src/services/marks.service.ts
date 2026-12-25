import prisma from "../config/prisma";
import { csvRow, parseCsv } from "../lib/csv";
import { httpError } from "../lib/http-error";
import { CIE_TEST_MAX, cieScore } from "../lib/risk";
import { ACTIVE_STUDENT } from "./access.service";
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
        where: { student: ACTIVE_STUDENT },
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
      prn: e.student.prnNumber,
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

/** Saves the marks of one CIE test for a batch of students. */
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
  if (new Set(entries.map((e) => e.enrollmentId)).size !== entries.length) {
    throw httpError(400, "Duplicate enrollmentId in entries");
  }
  await saveTests(entries.map((e) => ({ ...e, cieNumber })), facultyUserId);
  return { message: "Marks saved successfully", count: entries.length };
}

/**
 * Saves checked marks of one or more CIE tests together, then recalculates each student's
 * cumulative total (CourseEnrollment.cieMarks) from their stored tests.
 */
async function saveTests(entries: (MarksEntry & { cieNumber: number })[], facultyUserId: string) {
  const ids = [...new Set(entries.map((e) => e.enrollmentId))];
  const enrollments = await prisma.courseEnrollment.findMany({
    where: { id: { in: ids }, offering: { faculty: { userId: facultyUserId } } },
    include: {
      cieAssessments: true,
      offering: { include: { course: true } },
      student: { include: { user: { select: { name: true } }, mentor: { select: { userId: true } } } },
    },
  });
  if (enrollments.length !== ids.length) throw httpError(403, "Some students are not in a course assigned to you");

  // A total without its per-test marks cannot be recalculated; saving would destroy it
  const totalOnly = enrollments.filter((e) => (e.cieMarks ?? 0) > 0 && e.cieAssessments.length === 0);
  if (totalOnly.length > 0) {
    throw httpError(409, `${totalOnly.length} student(s) have a CIE total without per-test marks. Nothing was saved.`);
  }

  // Set-based statements: the number of round trips does not grow with the class size
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "CIEAssessment" (id, "enrollmentId", "cieNumber", "maxMarks", "marksObtained")
      SELECT gen_random_uuid()::text, v.id, v.cie, ${CIE_TEST_MAX}::float8, v.marks
      FROM unnest(
        ${entries.map((e) => e.enrollmentId)}::text[], ${entries.map((e) => e.cieNumber)}::int[], ${entries.map((e) => e.marks)}::float8[]
      ) AS v(id, cie, marks)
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
  const items: NewNotification[] = [];
  for (const e of enrollments) {
    const tests = new Map(e.cieAssessments.map((t) => [t.cieNumber, t.marksObtained]));
    const changed = entries.filter((x) => x.enrollmentId === e.id && x.marks !== null && x.marks !== (tests.get(x.cieNumber) ?? null));
    if (changed.length === 0) continue;

    const before = cieScore(e);
    const added = changed.some((x) => (tests.get(x.cieNumber) ?? null) === null);
    for (const x of changed) tests.set(x.cieNumber, x.marks);
    const now = cieScore({ cieMarks: null, cieAssessments: [...tests.values()].map((marksObtained) => ({ marksObtained })) })!;
    const course = e.offering.course.name;
    const list = changed.map((x) => `CIE ${x.cieNumber}: ${x.marks} out of ${CIE_TEST_MAX}`).join(", ");
    items.push({
      userId: e.student.userId,
      type: now < limit ? "warning" : "info",
      topic: "marks",
      title: `CIE ${changed.map((x) => x.cieNumber).join(", ")} marks ${added ? "entered" : "corrected"}`,
      message: `${course}: ${list}`,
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
}

async function classForMarks(offeringId: string, facultyUserId: string) {
  await assertTeachesOffering(offeringId, facultyUserId);
  return prisma.courseEnrollment.findMany({
    where: { offeringId, student: ACTIVE_STUDENT },
    include: { cieAssessments: true, student: { select: { prnNumber: true, user: { select: { name: true } } } } },
    orderBy: { student: { user: { name: "asc" } } },
  });
}

const TESTS = [1, 2, 3] as const;

/** The class list with the marks entered so far, to fill in with Excel and import again. */
export async function getMarksSheet(offeringId: string, facultyUserId: string) {
  const enrollments = await classForMarks(offeringId, facultyUserId);
  const rows = enrollments.map((e) => csvRow([
    e.student.prnNumber, e.student.user.name,
    ...TESTS.map((n) => e.cieAssessments.find((t) => t.cieNumber === n)?.marksObtained ?? ""),
  ]));
  return ["PRN,Name,CIE 1,CIE 2,CIE 3", ...rows].join("\n");
}

/**
 * Reads marks from a CSV file with a PRN column and one or more of CIE 1, CIE 2 and CIE 3.
 * An empty cell leaves the saved mark as it is, and AB means absent (0). One wrong row stops
 * the whole file. With checkOnly the result is reported but nothing is saved.
 */
export async function importMarks(offeringId: string, data: { csv?: unknown; checkOnly?: unknown }, facultyUserId: string) {
  const enrollments = await classForMarks(offeringId, facultyUserId);
  if (typeof data.csv !== "string" || !data.csv.trim()) throw httpError(400, "The file is empty");
  const [header, ...lines] = parseCsv(data.csv);
  const names = header.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const prnColumn = names.findIndex((n) => n === "prn" || n === "prnnumber");
  const testColumns = TESTS.map((cieNumber) => ({ cieNumber, column: names.indexOf(`cie${cieNumber}`) })).filter((t) => t.column >= 0);
  if (prnColumn < 0 || testColumns.length === 0) {
    throw httpError(400, "The first row must have the column PRN and at least one of CIE 1, CIE 2, CIE 3");
  }

  const byPrn = new Map(enrollments.map((e) => [e.student.prnNumber.toLowerCase(), e]));
  const errors: { row: number; message: string }[] = [];
  const entries: (MarksEntry & { cieNumber: number })[] = [];
  const seen = new Set<string>();
  let replaced = 0;
  lines.forEach((cells, i) => {
    if (cells.every((c) => !c)) return; // empty line
    const row = i + 2; // as numbered in Excel
    const prn = (cells[prnColumn] ?? "").replace(/^'/, "");
    const enrollment = byPrn.get(prn.toLowerCase());
    if (!enrollment) return void errors.push({ row, message: prn ? `PRN ${prn.slice(0, 30)} is not in this class` : "PRN is missing" });
    if (seen.has(enrollment.id)) return void errors.push({ row, message: `PRN ${prn} appears twice` });
    seen.add(enrollment.id);
    if ((enrollment.cieMarks ?? 0) > 0 && enrollment.cieAssessments.length === 0) {
      return void errors.push({ row, message: `PRN ${prn} has only a total from earlier, without marks per test` });
    }
    for (const { cieNumber, column } of testColumns) {
      const text = cells[column] ?? "";
      if (!text) continue;
      const marks = /^ab(sent)?$/i.test(text) ? 0 : /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
      if (!(marks <= CIE_TEST_MAX)) {
        errors.push({ row, message: `CIE ${cieNumber} is "${text.slice(0, 20)}"; it must be a number from 0 to ${CIE_TEST_MAX}, or AB` });
        continue;
      }
      const old = enrollment.cieAssessments.find((t) => t.cieNumber === cieNumber)?.marksObtained ?? null;
      if (old === marks) continue;
      if (old !== null) replaced++;
      entries.push({ enrollmentId: enrollment.id, cieNumber, marks });
    }
  });

  const result = {
    students: new Set(entries.map((e) => e.enrollmentId)).size,
    marks: entries.length,
    replaced,
    missing: enrollments.length - seen.size, // students of the class who are not in the file
    errors,
  };
  if (data.checkOnly) return result;
  if (errors.length > 0) throw httpError(400, `${errors.length} row(s) have errors. Nothing was saved.`);
  if (entries.length === 0) throw httpError(400, "The file has no new marks");
  await saveTests(entries, facultyUserId);
  await prisma.auditLog.create({
    data: {
      action: "MARKS_IMPORTED",
      entityType: "CourseOffering",
      entityId: offeringId,
      userId: facultyUserId,
      details: JSON.stringify({ students: result.students, marks: result.marks, replaced }),
    },
  });
  return result;
}

import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { dateText, today } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { buildPdf, PdfTable } from "../lib/pdf";
import { attendancePercent, CIE_TEST_MAX, cieScore } from "../lib/risk";
import { ACTIVE_STUDENT, currentOfferings } from "./access.service";
import { getThresholds } from "./config.service";
import { CURRENT_RECORD, currentSummary } from "./semester-record.service";

/** Marks of each test per course in the student's current semester. */
async function currentCourses(studentUserId: string) {
  const student = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: studentUserId } });
  const enrollments = await prisma.courseEnrollment.findMany({
    where: { studentId: student.id, offering: { semester: student.currentSemester } },
    include: {
      cieAssessments: { select: { cieNumber: true, marksObtained: true } },
      offering: { select: { lecturesConducted: true, course: { select: { name: true, courseCode: true } } } },
    },
    orderBy: { offering: { course: { name: "asc" } } },
  });
  return enrollments.map((e) => ({
    name: e.offering.course.name,
    code: e.offering.course.courseCode,
    lectures: e.offering.lecturesConducted,
    attended: e.lecturesAttended,
    attendance: attendancePercent(e, e.offering.lecturesConducted),
    tests: [1, 2, 3].map((n) => e.cieAssessments.find((t) => t.cieNumber === n)?.marksObtained ?? null),
    score: cieScore(e),
  }));
}

/** The figures behind the two charts on a student's page. Only the student's mentor sees them. */
export async function getStudentTrends(studentUserId: string, userId: string) {
  const student = await prisma.studentProfile.findUniqueOrThrow({
    where: { userId: studentUserId },
    select: { mentor: { select: { userId: true } } },
  });
  if (student.mentor?.userId !== userId) throw httpError(403, "Only the student's mentor can see these charts");

  const [weeks, courses, limits] = await Promise.all([
    prisma.$queryRaw<{ week: string; present: number; lectures: number }[]>`
      SELECT to_char(date_trunc('week', l.date), 'YYYY-MM-DD') AS week,
        count(*) FILTER (WHERE a.status = 'PRESENT')::int AS present,
        count(*)::int AS lectures
      FROM "LectureAttendance" a
      JOIN "Lecture" l ON l.id = a."lectureId"
      JOIN "CourseEnrollment" e ON e.id = a."enrollmentId"
      JOIN "CourseOffering" o ON o.id = e."offeringId"
      JOIN "StudentProfile" s ON s.id = e."studentId"
      WHERE s."userId" = ${studentUserId} AND o.semester = s."currentSemester"
        AND a.status IN ('PRESENT', 'ABSENT')
      GROUP BY 1 ORDER BY 1`,
    currentCourses(studentUserId),
    getThresholds(),
  ]);

  const marks = [0, 1, 2].map((i) => {
    const entered = courses.map((c) => c.tests[i]).filter((m) => m !== null);
    const sum = entered.reduce((a, m) => a + m, 0);
    return {
      test: `CIE ${i + 1}`,
      percent: entered.length ? Math.round((sum * 100) / (entered.length * CIE_TEST_MAX)) : null,
      courses: entered.length,
    };
  });
  return {
    attendance: weeks.map((w) => ({ ...w, percent: Math.round((w.present * 100) / w.lectures) })),
    marks,
    courses: courses.map(({ name, code, tests }) => ({ name, code, tests })),
    limits,
    maxMarks: CIE_TEST_MAX,
  };
}

const percent = (value: number | null) => (value === null ? "Not entered" : `${value}%`);

/** A printable progress report of one student. The mentor's private notes are left out. */
export async function studentReportPdf(studentUserId: string) {
  const [student, courses, thresholds] = await Promise.all([
    prisma.studentProfile.findUniqueOrThrow({
      where: { userId: studentUserId },
      include: {
        user: { select: { name: true, department: { select: { name: true } } } },
        mentor: { select: { user: { select: { name: true } } } },
        semesterRecords: CURRENT_RECORD,
        followUps: { orderBy: { createdAt: "asc" } },
      },
    }),
    currentCourses(studentUserId),
    getThresholds(),
  ]);
  const summary = currentSummary(student.semesterRecords, thresholds);
  const label = (text: string) => text.charAt(0) + text.slice(1).toLowerCase().replace(/_/g, " ");

  const file = await buildPdf({
    title: `Progress report: ${student.user.name}`,
    lines: [
      `PRN ${student.prnNumber}    ${student.user.department.name}    Semester ${student.currentSemester}, division ${student.division ?? "-"}`,
      `Mentor: ${student.mentor?.user.name ?? "Not assigned"}    Date: ${today()}`,
      `Overall attendance: ${summary.attendance}%    Overall CIE: ${percent(summary.marks)}    Status: ${label(summary.status.toUpperCase())}`,
      `Limits: attendance ${thresholds.attendance_threshold}%, CIE ${thresholds.marks_threshold}%`,
    ],
    tables: [
      {
        heading: "Courses this semester",
        columns: [
          { title: "Course", width: 34 },
          { title: "Attended", width: 13, right: true },
          { title: "Attendance", width: 12, right: true },
          { title: "CIE 1", width: 8, right: true },
          { title: "CIE 2", width: 8, right: true },
          { title: "CIE 3", width: 8, right: true },
          { title: "CIE %", width: 13, right: true },
        ],
        rows: courses.map((c) => [
          c.name, `${c.attended} of ${c.lectures}`, `${c.attendance}%`, ...c.tests, percent(c.score),
        ]),
        empty: "No courses in this semester yet",
      },
      {
        heading: "Mentor follow-ups",
        columns: [
          { title: "Date", width: 14 },
          { title: "Action", width: 34 },
          { title: "Attendance", width: 18 },
          { title: "CIE", width: 18 },
          { title: "Result", width: 16 },
        ],
        rows: student.followUps.map((f) => [
          dateText(f.createdAt),
          label(f.action),
          `${f.attendanceBefore}%${f.attendanceAfter === null ? "" : ` to ${f.attendanceAfter}%`}`,
          `${percent(f.marksBefore)}${f.marksAfter === null ? "" : ` to ${f.marksAfter}%`}`,
          f.outcome ? label(f.outcome) : "Open",
        ]),
        empty: "No follow-ups recorded",
      },
    ],
  });
  return { file, name: `report-${student.prnNumber}.pdf` };
}

/** A printable list of students with their status: a mentor's, a teacher's, or an HOD's whole department. */
export async function studentListPdf(list: unknown, userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { facultyProfile: true, department: { select: { name: true } } },
  });
  let where: Prisma.StudentProfileWhereInput;
  let title: string;
  if (list === "mentees") {
    where = { mentorId: user.facultyProfile?.id ?? "none" };
    title = `Mentees of ${user.name}`;
  } else if (list === "courses") {
    where = { courseEnrollments: { some: { offering: await currentOfferings(userId) } } };
    title = `Students taught by ${user.name}`;
  } else if (list === "department") {
    if ((user.facultyProfile?.adminRole ?? "NONE") === "NONE") throw httpError(403, "Only the HOD can print the whole department");
    where = { user: { departmentId: user.departmentId } };
    title = `Students of ${user.department.name}`;
  } else {
    throw httpError(400, "list must be mentees, courses or department");
  }

  const [students, thresholds] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { AND: [where, ACTIVE_STUDENT, { courseEnrollments: { some: {} } }] },
      include: {
        user: { select: { name: true } },
        mentor: { select: { user: { select: { name: true } } } },
        semesterRecords: CURRENT_RECORD,
      },
      orderBy: { user: { name: "asc" } },
    }),
    getThresholds(),
  ]);
  const all = students.map((s) => ({ ...s, summary: currentSummary(s.semesterRecords, thresholds) }));
  const group = (status: string, heading: string): PdfTable => {
    const rows = all.filter((s) => s.summary.status === status);
    return {
      heading: `${heading}: ${rows.length}`,
      columns: [
        { title: "PRN", width: 13 },
        { title: "Student", width: 24 },
        { title: "Semester", width: 11, right: true },
        { title: "Division", width: 10 },
        { title: "Attendance", width: 13, right: true },
        { title: "CIE", width: 13, right: true },
        { title: "Mentor", width: 32 },
      ],
      rows: rows.map((s) => [
        s.prnNumber, s.user.name, s.currentSemester, s.division, `${s.summary.attendance}%`, percent(s.summary.marks),
        s.mentor?.user.name ?? "Not assigned",
      ]),
      empty: "None",
    };
  };
  return buildPdf({
    title,
    lines: [
      `${all.length} students    Date: ${today()}`,
      `Limits: attendance ${thresholds.attendance_threshold}%, CIE ${thresholds.marks_threshold}%`,
    ],
    tables: [group("critical", "Critical"), group("warning", "Warning"), group("safe", "Safe")],
  });
}

import prisma from "../config/prisma";
import { LectureStatus } from "@prisma/client";
import { dateText, parseDate, today } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { attendancePercent } from "../lib/risk";
import { getThresholds } from "./config.service";
import { NewNotification, notify } from "./notification.service";
import { markPredictionsStale } from "./prediction-cache.service";

/** The leave covering a date, by student profile id. */
function approvedLeaves(date: Date) {
  return { status: "APPROVED" as const, dateFrom: { lte: date }, dateTo: { gte: date } };
}

/**
 * Returns students for a specific course offering + division, ready for marking.
 * Students with approved leave on the given date are flagged.
 */
export async function getStudentsForAttendance(offeringId: string, facultyUserId: string, dateValue: string = today()) {
  const date = parseDate(dateValue, "date");
  await assertTeachesOffering(offeringId, facultyUserId);

  const offering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    include: {
      course: true,
      enrollments: {
        include: {
          student: {
            include: {
              user: { select: { id: true, name: true } },
              leaveRequests: { where: approvedLeaves(date), select: { leaveType: true, reason: true } },
            },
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
      lecturesConducted: offering.lecturesConducted,
    },
    students: offering.enrollments.map((e) => ({
      enrollmentId: e.id,
      studentId: e.student.userId,
      name: e.student.user.name,
      leave: e.student.leaveRequests[0] ?? null,
      lecturesAttended: e.lecturesAttended,
      dutyLeaves: e.dutyLeavesGranted,
      exempted: e.exemptedLectures,
      attendancePercent: attendancePercent(e, offering.lecturesConducted),
    })),
  };
}

/** Faculty may only work with offerings assigned to them. */
export async function assertTeachesOffering(offeringId: string, facultyUserId: string) {
  const offering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    select: { faculty: { select: { userId: true } } },
  });
  if (!offering) throw httpError(404, "Course offering not found");
  if (offering.faculty.userId !== facultyUserId) {
    throw httpError(403, "You are not assigned to this course");
  }
}

const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "DL"];

interface AttendanceEntry {
  enrollmentId: string;
  status: "PRESENT" | "ABSENT" | "DL";
}

const MIN_LECTURES_FOR_WARNING = 5; // with fewer, one absence already looks alarming

interface MarkOptions {
  date?: string;
  /** Confirms that a second lecture was held on the same day, so it is not a double click. */
  anotherLecture?: boolean;
}

/**
 * Saves one lecture: who was present, absent or on duty leave, and the running totals.
 * A student marked absent who has approved leave for that date is excused automatically.
 */
export async function markAttendance(
  offeringId: string,
  entries: AttendanceEntry[],
  facultyUserId: string,
  { date: dateValue = today(), anotherLecture = false }: MarkOptions = {}
) {
  const date = parseDate(dateValue, "date");
  if (dateValue > today()) throw httpError(400, "Attendance cannot be saved for a future date");
  if (!Array.isArray(entries) || entries.length === 0) {
    throw httpError(400, "entries must be a non-empty array");
  }
  if (entries.some((e) => !e?.enrollmentId || !ATTENDANCE_STATUSES.includes(e.status))) {
    throw httpError(400, "Each entry needs an enrollmentId and a status of PRESENT, ABSENT or DL");
  }
  const enrollmentIds = new Set(entries.map((e) => e.enrollmentId));
  if (enrollmentIds.size !== entries.length) throw httpError(400, "Duplicate enrollmentId in entries");

  await assertTeachesOffering(offeringId, facultyUserId);
  const matching = await prisma.courseEnrollment.count({
    where: { id: { in: [...enrollmentIds] }, offeringId },
  });
  if (matching !== enrollmentIds.size) throw httpError(400, "Some entries do not belong to this course");

  const marked = new Map(entries.map((e) => [e.enrollmentId, e.status]));

  // One transaction, so a failure can never count the lecture without the students
  const statuses = await prisma.$transaction(async (tx) => {
    // This update also locks the course: leave approved at the same moment waits for the lecture
    await tx.courseOffering.update({ where: { id: offeringId }, data: { lecturesConducted: { increment: 1 } } });

    if (!anotherLecture && (await tx.lecture.count({ where: { offeringId, date } })) > 0) {
      throw httpError(409, `Attendance for ${dateValue} is already saved for this course`);
    }

    const enrolled = await tx.courseEnrollment.findMany({
      where: { offeringId },
      select: { id: true, student: { select: { leaveRequests: { where: approvedLeaves(date), select: { leaveType: true } } } } },
    });
    const result = new Map<string, LectureStatus>();
    for (const e of enrolled) {
      const status = marked.get(e.id) ?? "ABSENT";
      const leave = e.student.leaveRequests[0];
      result.set(e.id, status === "ABSENT" && leave ? leaveStatus(leave.leaveType) : status);
    }

    await tx.lecture.create({
      data: {
        offeringId,
        date,
        records: { createMany: { data: [...result].map(([enrollmentId, status]) => ({ enrollmentId, status })) } },
      },
    });
    const idsWith = (status: LectureStatus) => [...result].filter(([, s]) => s === status).map(([id]) => id);
    await tx.courseEnrollment.updateMany({ where: { id: { in: idsWith("PRESENT") } }, data: { lecturesAttended: { increment: 1 } } });
    await tx.courseEnrollment.updateMany({ where: { id: { in: idsWith("DL") } }, data: { dutyLeavesGranted: { increment: 1 } } });
    await tx.courseEnrollment.updateMany({ where: { id: { in: idsWith("EXEMPT") } }, data: { exemptedLectures: { increment: 1 } } });
    return result;
  }, { maxWait: 10000, timeout: 20000 });

  // The lecture count changed for everyone enrolled, not only for the students in the list
  await markPredictionsStale({ courseEnrollments: { some: { offeringId } } });
  await warnLowAttendance(offeringId, statuses);

  return { message: "Attendance marked successfully", count: statuses.size };
}

/** How an approved leave is written in the lecture record. */
export function leaveStatus(leaveType: string): LectureStatus {
  return leaveType === "EXEMPTION" ? "EXEMPT" : "DL";
}

/** Tells the student and mentor once, when this lecture took the attendance below the limit. */
async function warnLowAttendance(offeringId: string, statuses: Map<string, LectureStatus>) {
  const [offering, { attendance_threshold: limit }] = await Promise.all([
    prisma.courseOffering.findUniqueOrThrow({
      where: { id: offeringId },
      include: {
        course: true,
        enrollments: {
          where: { id: { in: [...statuses].filter(([, s]) => s === "ABSENT").map(([id]) => id) } },
          include: { student: { include: { user: { select: { name: true } }, mentor: { select: { userId: true } } } } },
        },
      },
    }),
    getThresholds(),
  ]);
  const conducted = offering.lecturesConducted;
  if (conducted < MIN_LECTURES_FOR_WARNING) return;

  const items: NewNotification[] = [];
  for (const e of offering.enrollments) {
    const now = attendancePercent(e, conducted);
    const wasBelow = conducted > MIN_LECTURES_FOR_WARNING && attendancePercent(e, conducted - 1) < limit;
    if (now >= limit || wasBelow) continue;
    items.push({
      userId: e.student.userId,
      type: "warning",
      topic: "attendance",
      title: "Attendance below the limit",
      message: `Your attendance in ${offering.course.name} is now ${now}% (required: ${limit}%)`,
      link: "/student/subjects",
    });
    if (e.student.mentor) {
      items.push({
        userId: e.student.mentor.userId,
        type: "warning",
        topic: "attendance",
        title: "Mentee attendance below the limit",
        message: `${e.student.user.name} is now at ${now}% in ${offering.course.name}`,
        link: `/faculty/student/${e.student.userId}`,
      });
    }
  }
  await notify(items);
}

/** Lectures saved for a course, newest first. Lectures from before dates were recorded are not listed. */
export async function getLectureHistory(offeringId: string, facultyUserId: string) {
  await assertTeachesOffering(offeringId, facultyUserId);
  const [lectures, counts] = await Promise.all([
    prisma.lecture.findMany({ where: { offeringId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    prisma.lectureAttendance.groupBy({ by: ["lectureId", "status"], where: { lecture: { offeringId } }, _count: { _all: true } }),
  ]);
  const count = (lectureId: string, status: LectureStatus) =>
    counts.find((c) => c.lectureId === lectureId && c.status === status)?._count._all ?? 0;
  return lectures.map((l) => ({
    id: l.id,
    date: dateText(l.date),
    present: count(l.id, "PRESENT"),
    absent: count(l.id, "ABSENT"),
    excused: count(l.id, "DL") + count(l.id, "EXEMPT"),
  }));
}

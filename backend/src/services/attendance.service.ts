import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { attendancePercent } from "../lib/risk";
import { markPredictionsStale } from "./prediction-cache.service";

/**
 * Returns students for a specific course offering + division, ready for marking.
 */
export async function getStudentsForAttendance(offeringId: string, facultyUserId: string) {
  await assertTeachesOffering(offeringId, facultyUserId);

  const offering = await prisma.courseOffering.findUnique({
    where: { id: offeringId },
    include: {
      course: true,
      enrollments: {
        include: {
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
      lecturesConducted: offering.lecturesConducted,
    },
    students: offering.enrollments.map((e) => ({
      enrollmentId: e.id,
      studentId: e.student.userId,
      name: e.student.user.name,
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

/**
 * Marks attendance for a batch of students in a single lecture.
 * Increments lecturesConducted on the offering and lecturesAttended on each present student.
 */
export async function markAttendance(offeringId: string, entries: AttendanceEntry[], facultyUserId: string) {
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

  const idsWith = (status: AttendanceEntry["status"]) =>
    entries.filter((e) => e.status === status).map((e) => e.enrollmentId);

  // One transaction, so a failure can never count the lecture without the students
  await prisma.$transaction([
    prisma.courseOffering.update({
      where: { id: offeringId },
      data: { lecturesConducted: { increment: 1 } },
    }),
    prisma.courseEnrollment.updateMany({
      where: { id: { in: idsWith("PRESENT") } },
      data: { lecturesAttended: { increment: 1 } },
    }),
    prisma.courseEnrollment.updateMany({
      where: { id: { in: idsWith("DL") } },
      data: { dutyLeavesGranted: { increment: 1 } },
    }),
    // ABSENT = no change needed
  ]);

  // The lecture count changed for everyone enrolled, not only for the students in the list
  await markPredictionsStale({ courseEnrollments: { some: { offeringId } } });

  return { message: "Attendance marked successfully", count: entries.length };
}

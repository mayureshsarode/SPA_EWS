import { FollowUp, FollowUpOutcome } from "@prisma/client";
import prisma from "../config/prisma";
import { dateText, parseDate } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { CIE_TESTS, suggestOutcome, summarizeStudent } from "../lib/risk";
import { canViewStudent } from "./access.service";
import { getThresholds } from "./config.service";

const ACTIONS = ["COUNSELLING_SESSION", "PHONE_CALL", "WARNING_LETTER_SENT", "MENTORING_MEETING", "REMEDIAL_CLASS", "OTHER"];
const OUTCOMES: FollowUpOutcome[] = ["IMPROVED", "NO_CHANGE", "WORSE"];

async function currentFigures(studentUserId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    include: { courseEnrollments: { include: { offering: true, cieAssessments: CIE_TESTS } } },
  });
  if (!student) throw httpError(404, "Student not found");
  return {
    studentId: student.id,
    now: summarizeStudent(student.courseEnrollments, student.currentSemester, await getThresholds()),
  };
}

function before(f: FollowUp) {
  return { attendance: f.attendanceBefore, marks: f.marksBefore, status: f.statusBefore };
}

/** Everything done for a student, newest first, including notes written before follow-ups existed. */
export async function getFollowUps(studentUserId: string) {
  const [{ studentId, now }, olderNotes] = await Promise.all([
    currentFigures(studentUserId),
    prisma.auditLog.findMany({
      where: { entityType: "StudentCounselling", entityId: studentUserId },
      include: { user: { select: { name: true } } },
    }),
  ]);
  const followUps = await prisma.followUp.findMany({
    where: { studentId },
    include: { createdBy: { select: { name: true } } },
  });

  const items = [
    ...followUps.map((f) => ({
      id: f.id,
      action: f.action,
      notes: f.notes,
      reviewDate: dateText(f.reviewDate),
      createdAt: f.createdAt,
      createdBy: f.createdBy?.name ?? "Former staff member",
      outcome: f.outcome as string | null,
      outcomeNotes: f.outcomeNotes,
      reviewedAt: f.reviewedAt,
      before: before(f),
      after: f.outcome === "PENDING"
        ? null
        : { attendance: f.attendanceAfter, marks: f.marksAfter, status: f.statusAfter },
      suggestedOutcome: f.outcome === "PENDING" ? suggestOutcome(before(f), now) : null,
    })),
    ...olderNotes.map((l) => {
      const details = l.details ? JSON.parse(l.details) : {};
      return {
        id: l.id,
        action: l.action,
        notes: details.notes ?? "",
        reviewDate: details.followUpDate || null,
        createdAt: l.createdAt,
        createdBy: l.user.name,
        outcome: null, // an older note: nothing to compare
        outcomeNotes: null,
        reviewedAt: null,
        before: null,
        after: null,
        suggestedOutcome: null,
      };
    }),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return { now, items };
}

export async function addFollowUp(
  studentUserId: string,
  userId: string,
  data: { action?: string; notes?: string; reviewDate?: string }
) {
  if (!data.action || !ACTIONS.includes(data.action)) throw httpError(400, `action must be one of ${ACTIONS.join(", ")}`);
  if (typeof data.notes !== "string" || !data.notes.trim()) throw httpError(400, "notes are required");
  const reviewDate = data.reviewDate ? parseDate(data.reviewDate, "reviewDate") : null;

  const { studentId, now } = await currentFigures(studentUserId);
  const { id } = await prisma.followUp.create({
    data: {
      studentId,
      createdById: userId,
      action: data.action,
      notes: data.notes.trim(),
      reviewDate,
      attendanceBefore: now.attendance,
      marksBefore: now.marks,
      statusBefore: now.status,
    },
  });
  return { id };
}

/** Records whether the student improved, together with the figures on the day of the review. */
export async function reviewFollowUp(followUpId: string, userId: string, data: { outcome?: string; notes?: string }) {
  const outcome = data.outcome as FollowUpOutcome;
  if (!OUTCOMES.includes(outcome)) throw httpError(400, `outcome must be one of ${OUTCOMES.join(", ")}`);

  const followUp = await prisma.followUp.findUnique({
    where: { id: followUpId },
    include: { student: { select: { userId: true } } },
  });
  if (!followUp) throw httpError(404, "Follow-up not found");
  if (!(await canViewStudent(userId, followUp.student.userId))) throw httpError(403, "This student is not assigned to you");

  const { now } = await currentFigures(followUp.student.userId);
  const { count } = await prisma.followUp.updateMany({
    where: { id: followUpId, outcome: "PENDING" },
    data: {
      outcome,
      outcomeNotes: typeof data.notes === "string" ? data.notes.trim() || null : null,
      attendanceAfter: now.attendance,
      marksAfter: now.marks,
      statusAfter: now.status,
      reviewedAt: new Date(),
    },
  });
  if (count === 0) throw httpError(409, "This follow-up has already been reviewed");
  return { message: "Review saved" };
}

/** The signed-in mentor's open follow-ups, the ones due first, and how the reviewed ones turned out. */
export async function getMyFollowUps(userId: string) {
  const [open, reviewed] = await Promise.all([
    prisma.followUp.findMany({
      where: { createdById: userId, outcome: "PENDING" },
      include: { student: { select: { userId: true, user: { select: { name: true } } } } },
      orderBy: { reviewDate: { sort: "asc", nulls: "last" } },
    }),
    prisma.followUp.groupBy({
      by: ["outcome"],
      where: { createdById: userId, outcome: { not: "PENDING" } },
      _count: { id: true },
    }),
  ]);
  const count = (outcome: FollowUpOutcome) => reviewed.find((r) => r.outcome === outcome)?._count.id ?? 0;
  return {
    open: open.map((f) => ({
      id: f.id,
      studentId: f.student.userId,
      studentName: f.student.user.name,
      action: f.action,
      reviewDate: dateText(f.reviewDate),
    })),
    improved: count("IMPROVED"),
    noChange: count("NO_CHANGE"),
    worse: count("WORSE"),
  };
}

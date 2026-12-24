import prisma from "../config/prisma";
import { dateText, parseDate } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { visibleStudents } from "./access.service";
import { leaveStatus } from "./attendance.service";
import { notify } from "./notification.service";
import { markPredictionsStale } from "./prediction-cache.service";

/**
 * Faculty submits a DL/Exemption request for a student.
 * Creates one LeaveRequest per student in the list.
 */
export async function createLeaveRequest(data: {
  requesterId: string; // Faculty's FacultyProfile ID
  leaveType: "DL" | "EXEMPTION";
  reason: string;
  studentIds: string[];
  dateFrom: string;
  dateTo?: string;
  proofDocumentUrl?: string;
}) {
  if (!["DL", "EXEMPTION"].includes(data.leaveType)) {
    throw httpError(400, "leaveType must be DL or EXEMPTION");
  }
  const dateFrom = parseDate(data.dateFrom, "dateFrom");
  const dateTo = data.dateTo ? parseDate(data.dateTo, "dateTo") : dateFrom;
  if (dateTo < dateFrom) throw httpError(400, "dateTo cannot be before dateFrom");
  // Opened by the HOD, so only a web address is accepted, never a script link
  if (data.proofDocumentUrl && !/^https?:\/\//i.test(data.proofDocumentUrl)) {
    throw httpError(400, "The document link must start with http:// or https://");
  }

  // Resolve the faculty profile ID from the user ID
  const facultyProfile = await prisma.facultyProfile.findUnique({
    where: { userId: data.requesterId },
  });

  if (!facultyProfile) {
    throw Object.assign(new Error("Faculty profile not found"), { statusCode: 404 });
  }

  // Resolve student profile IDs from user IDs
  const studentProfiles = await prisma.studentProfile.findMany({
    where: { AND: [{ userId: { in: data.studentIds } }, await visibleStudents(data.requesterId)] },
    select: { id: true, userId: true },
  });

  if (studentProfiles.length !== new Set(data.studentIds).size) {
    throw httpError(403, "Some of these students are not assigned to you");
  }

  // Create one leave request per student
  const requests = await prisma.$transaction(
    studentProfiles.map((sp) =>
      prisma.leaveRequest.create({
        data: {
          requesterId: facultyProfile.id,
          studentId: sp.id,
          leaveType: data.leaveType,
          reason: data.reason,
          dateFrom,
          dateTo,
          proofDocumentUrl: data.proofDocumentUrl || null,
        },
      })
    )
  );

  // Log the action
  await prisma.auditLog.create({
    data: {
      action: "LEAVE_REQUEST_CREATED",
      entityType: "LeaveRequest",
      entityId: requests.map((r) => r.id).join(","),
      userId: data.requesterId,
      details: JSON.stringify({
        leaveType: data.leaveType,
        reason: data.reason,
        studentCount: studentProfiles.length,
      }),
    },
  });

  const requester = await prisma.user.findUniqueOrThrow({ where: { id: data.requesterId }, select: { name: true, departmentId: true } });
  const approvers = await prisma.user.findMany({
    where: {
      departmentId: requester.departmentId,
      id: { not: data.requesterId },
      OR: [{ role: { in: ["ADMIN", "SUPER_ADMIN"] } }, { role: "FACULTY", facultyProfile: { adminRole: { not: "NONE" } } }],
    },
    select: { id: true, role: true },
  });
  await notify(approvers.map((a) => ({
    userId: a.id,
    type: "info",
    title: "Leave request waiting",
    message: `${requester.name} asked for leave for ${requests.length} student(s): ${data.reason}`,
    link: a.role === "FACULTY" ? "/faculty/cc" : "/admin/approvals",
  })));

  return {
    message: `Leave request submitted for ${requests.length} student(s)`,
    requestIds: requests.map((r) => r.id),
  };
}

/**
 * Get leave requests with optional status filter.
 * Scoped: teachers see their own requests, an HOD the department's, admins all.
 */
export async function getLeaveRequests(
  userId: string,
  status?: string
) {
  const viewer = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { facultyProfile: { select: { adminRole: true } } },
  });
  const isHod = viewer.role === "FACULTY" && (viewer.facultyProfile?.adminRole ?? "NONE") !== "NONE";
  const where: any = {};
  if (viewer.role === "FACULTY") {
    where.requester = isHod ? { user: { departmentId: viewer.departmentId } } : { userId };
  }

  if (status && status !== "all") {
    where.status = status.toUpperCase();
  }

  const requests = await prisma.leaveRequest.findMany({
    where,
    include: {
      requester: {
        include: {
          user: { select: { id: true, name: true, email: true, departmentId: true } },
        },
      },
      student: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      },
      approver: {
        include: {
          user: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const canResolve = isHod || viewer.role !== "FACULTY";
  return requests.map((r) => ({
    canResolve: canResolve && r.status === "PENDING",
    dateFrom: dateText(r.dateFrom),
    dateTo: dateText(r.dateTo),
    id: r.id,
    leaveType: r.leaveType,
    reason: r.reason,
    proofDocumentUrl: r.proofDocumentUrl,
    status: r.status,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
    requester: {
      id: r.requester.user.id,
      name: r.requester.user.name,
      email: r.requester.user.email,
    },
    student: {
      id: r.student.user.id,
      name: r.student.user.name,
      email: r.student.user.email,
    },
    approver: r.approver
      ? { id: r.approver.user.id, name: r.approver.user.name }
      : null,
  }));
}

/**
 * Approve or reject a leave request.
 * If approved, lectures already held on those dates change from absent to excused.
 * Lectures held later on those dates are excused when their attendance is saved.
 */
export async function updateLeaveStatus(
  requestId: string,
  newStatus: "approved" | "rejected",
  approverUserId: string
) {
  const request = await prisma.leaveRequest.findUnique({
    where: { id: requestId },
    include: { student: { include: { user: { select: { name: true } } } }, requester: { include: { user: { select: { departmentId: true } } } } },
  });

  if (!request) {
    throw Object.assign(new Error("Leave request not found"), { statusCode: 404 });
  }

  if (request.status !== "PENDING") {
    throw Object.assign(
      new Error(`Request already ${request.status.toLowerCase()}`),
      { statusCode: 400 }
    );
  }

  // Resolve approver's faculty profile
  const approver = await prisma.user.findUnique({
    where: { id: approverUserId },
    include: { facultyProfile: true },
  });
  if (!approver) throw httpError(404, "Approver not found");
  const approverProfile = approver.facultyProfile;

  // Regular faculty can request leave; only an HOD may resolve requests, and only in their department
  if (approver.role === "FACULTY") {
    const isHod = !!approverProfile && approverProfile.adminRole !== "NONE";
    if (!isHod || request.requester.user.departmentId !== approver.departmentId) {
      throw httpError(403, "Only the department HOD or an admin can resolve leave requests");
    }
  }

  const dbStatus = newStatus.toUpperCase() as "APPROVED" | "REJECTED";

  const { dateFrom, dateTo } = request;
  if (dbStatus === "APPROVED" && (!dateFrom || !dateTo)) {
    throw httpError(409, "This older request has no dates. Reject it and ask for a new one.");
  }

  const excused = await prisma.$transaction(async (tx) => {
    const { count } = await tx.leaveRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: { status: dbStatus, approverId: approverProfile?.id || null, resolvedAt: new Date() },
    });
    if (count === 0) throw httpError(409, "This request has just been resolved by someone else");
    if (dbStatus === "REJECTED") return 0;

    // Wait for lectures of these courses that are being saved right now, so none is missed
    await tx.$queryRaw`
      SELECT o.id FROM "CourseOffering" o
      WHERE o.id IN (SELECT "offeringId" FROM "CourseEnrollment" WHERE "studentId" = ${request.studentId})
      ORDER BY o.id FOR UPDATE`;
    const missed = await tx.lectureAttendance.findMany({
      where: {
        status: "ABSENT",
        enrollment: { studentId: request.studentId },
        lecture: { date: { gte: dateFrom!, lte: dateTo! } },
      },
    });
    const status = leaveStatus(request.leaveType);
    for (const enrollmentId of new Set(missed.map((m) => m.enrollmentId))) {
      const lectureIds = missed.filter((m) => m.enrollmentId === enrollmentId).map((m) => m.lectureId);
      await tx.lectureAttendance.updateMany({ where: { enrollmentId, lectureId: { in: lectureIds } }, data: { status } });
      const increment = { increment: lectureIds.length };
      await tx.courseEnrollment.update({
        where: { id: enrollmentId },
        data: status === "DL" ? { dutyLeavesGranted: increment } : { exemptedLectures: increment },
      });
    }
    return missed.length;
  }, { maxWait: 10000, timeout: 20000 });

  if (excused > 0) await markPredictionsStale({ id: request.studentId });

  const dates = dateFrom && dateTo ? ` for ${dateText(dateFrom)}${dateTo > dateFrom ? ` to ${dateText(dateTo)}` : ""}` : "";
  await notify([
    {
      userId: request.requester.userId,
      type: dbStatus === "APPROVED" ? "success" : "warning",
      title: `Leave request ${newStatus}`,
      message: `${request.student.user.name}: ${request.reason}${dates}`,
      link: "/faculty/cc",
    },
    ...(dbStatus === "APPROVED" ? [{
      userId: request.student.userId,
      type: "success" as const,
      title: "Leave approved",
      message: `${request.reason}${dates}. Lectures you miss on these dates are not counted.`,
      link: "/student/subjects",
    }] : []),
  ]);

  // Audit log
  await prisma.auditLog.create({
    data: {
      action: `LEAVE_REQUEST_${dbStatus}`,
      entityType: "LeaveRequest",
      entityId: requestId,
      userId: approverUserId,
      details: JSON.stringify({
        leaveType: request.leaveType,
        studentId: request.studentId,
      }),
    },
  });

  return { message: `Leave request ${newStatus}` };
}

import prisma from "../config/prisma";
import { csvRow } from "../lib/csv";
import { parseDate } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { getDepartmentScope } from "./access.service";
import { assertWholeCollege } from "./admin-access";

/**
 * Get paginated audit log entries.
 */
export async function getAuditLog(options: {
  search?: string;
  action?: string;
  limit?: number;
  offset?: number;
}, requestingUserId: string) {
  const where: any = {};
  const scope = await getDepartmentScope(requestingUserId);
  if (scope !== null) where.user = { departmentId: scope }; // dept admins see their own department's history
  if (options.action && options.action !== "all") {
    where.action = options.action;
  }
  if (options.search) {
    where.OR = [
      { action: { contains: options.search, mode: "insensitive" } },
      { entityType: { contains: options.search, mode: "insensitive" } },
      { details: { contains: options.search, mode: "insensitive" } },
      { user: { name: { contains: options.search, mode: "insensitive" } } },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: options.limit || 50,
      skip: options.offset || 0,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    logs: logs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      user: l.user,
      details: l.details ? JSON.parse(l.details) : null,
      createdAt: l.createdAt,
    })),
    total,
    limit: options.limit || 50,
    offset: options.offset || 0,
  };
}

const MIN_HISTORY_DAYS = 180;

/** Old history. Mentors' notes from before follow-ups existed are student records, so they are left out. */
function oldHistory(before: unknown) {
  const date = parseDate(before, "before");
  if (Date.now() - date.getTime() < MIN_HISTORY_DAYS * 24 * 60 * 60 * 1000) {
    throw httpError(400, `Only history older than ${MIN_HISTORY_DAYS} days can be cleaned`);
  }
  return { createdAt: { lt: date }, entityType: { not: "StudentCounselling" } };
}

/** The history that cleanAuditLog() would delete, as a file to keep. */
export async function exportOldAuditLog(before: unknown, userId: string) {
  await assertWholeCollege(userId);
  const logs = await prisma.auditLog.findMany({
    where: oldHistory(before),
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  const rows = logs.map((l) => csvRow([
    l.createdAt.toISOString(), l.action, l.user?.name ?? "Deleted user", l.user?.email ?? "", l.entityType, l.entityId, l.details ?? "",
  ]));
  return { count: logs.length, csv: ["Date,Action,User,Email,Type,Record,Details", ...rows].join("\n") };
}

/** Deletes old history. The count of the downloaded copy must match, so nothing unsaved is lost. */
export async function cleanAuditLog(data: { before?: unknown; count?: unknown }, userId: string) {
  await assertWholeCollege(userId);
  const where = oldHistory(data.before);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.auditLog.deleteMany({ where });
    if (count !== data.count) throw httpError(409, "The history has changed since the copy was downloaded. Download it again.");
    await tx.auditLog.create({
      data: {
        action: "HISTORY_CLEANED",
        entityType: "AuditLog",
        entityId: "bulk",
        userId,
        details: JSON.stringify({ before: data.before, entries: count }),
      },
    });
  });
  return { message: `${data.count} old entries deleted` };
}

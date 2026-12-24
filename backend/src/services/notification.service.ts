import prisma from "../config/prisma";
import { today, parseDate } from "../lib/dates";
import { httpError } from "../lib/http-error";

export interface NewNotification {
  userId: string;
  type: "info" | "success" | "warning" | "critical";
  title: string;
  message: string;
  link?: string;
  /** Set for messages the user can switch off in Settings. */
  topic?: "attendance" | "marks";
}

/** Saves notifications. A failure is only logged: the action that caused them has already succeeded. */
export async function notify(items: NewNotification[]) {
  if (items.length === 0) return;
  try {
    const users = await prisma.user.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.userId))] } },
      select: { id: true, notificationPrefs: true },
    });
    const prefs = new Map(users.map((u) => [u.id, (u.notificationPrefs ?? {}) as Record<string, boolean>]));
    await prisma.notification.createMany({
      data: items
        .filter((i) => prefs.has(i.userId) && !(i.topic && prefs.get(i.userId)![i.topic] === false))
        .map(({ topic: _topic, ...data }) => data),
    });
  } catch (err) {
    console.error("Could not save notifications:", err);
  }
}

export async function getNotifications(userId: string) {
  await addDueReviewReminders(userId);
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { unread, items: items.map(({ userId: _userId, ...n }) => n) };
}

/** Marks one notification as read, or all of them when no id is given. */
export async function markNotificationsRead(userId: string, id?: string) {
  const { count } = await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(id ? { id } : {}) },
    data: { readAt: new Date() },
  });
  if (id && count === 0 && !(await prisma.notification.count({ where: { id, userId } }))) {
    throw httpError(404, "Notification not found");
  }
  return { markedAsRead: count };
}

/** There is no scheduler yet, so due reviews are noticed when the mentor's page checks for news. */
async function addDueReviewReminders(userId: string) {
  const due = await prisma.followUp.findMany({
    where: { createdById: userId, outcome: "PENDING", reminded: false, reviewDate: { lte: parseDate(today(), "today") } },
    include: { student: { select: { userId: true, user: { select: { name: true } } } } },
  });
  for (const f of due) {
    // Only the request that changes the flag writes the reminder, so two open tabs send one
    const { count } = await prisma.followUp.updateMany({ where: { id: f.id, reminded: false }, data: { reminded: true } });
    if (count === 0) continue;
    await notify([{
      userId,
      type: "warning",
      title: "Follow-up review due",
      message: `Check whether ${f.student.user.name} has improved, and record the result`,
      link: `/faculty/student/${f.student.userId}?tab=follow-ups`,
    }]);
  }
}

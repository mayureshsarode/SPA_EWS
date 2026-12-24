import mongoose from "mongoose";
import { ChatMessage } from "../models/ChatMessage";
import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";
import { canViewStudent } from "./access.service";
import { notify } from "./notification.service";
import { getStudentFaculty } from "./student.service";

const MAX_MESSAGE_LENGTH = 2000;

/** Without this check, every request would wait ten seconds before failing. */
export function assertChatAvailable() {
  if (mongoose.connection.readyState !== 1) throw httpError(503, "Chat is not available right now");
}

function chatLink(receiverRole: string, senderId: string) {
  return `/${receiverRole === "STUDENT" ? "student" : "faculty"}/messages?with=${senderId}`;
}

/** Students write only to the staff responsible for them, and staff only to those students or other staff. */
async function assertMayMessage(sender: { id: string; role: string }, receiver: { id: string; role: string }) {
  if (sender.id === receiver.id) throw httpError(400, "You cannot message yourself");
  const students = [sender, receiver].filter((u) => u.role === "STUDENT");
  if (students.length === 0) return;
  const staff = sender.role === "STUDENT" ? receiver : sender;
  if (students.length === 2 || !(await canViewStudent(staff.id, students[0].id))) {
    throw httpError(403, "You can only message your own mentor, teachers or students");
  }
}

/** People this user can start a conversation with. */
export async function getContacts(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      studentProfile: { include: { mentor: { include: { user: { select: { id: true, name: true } } } } } },
      facultyProfile: { include: { mentoredStudents: { include: { user: { select: { id: true, name: true } } } } } },
    },
  });
  if (user.studentProfile) {
    const contacts = new Map<string, { id: string; name: string; about: string }>();
    const mentor = user.studentProfile.mentor?.user;
    if (mentor) contacts.set(mentor.id, { ...mentor, about: "Your mentor" });
    for (const f of await getStudentFaculty(userId)) {
      if (!contacts.has(f.id)) contacts.set(f.id, { id: f.id, name: f.name, about: f.course });
    }
    return [...contacts.values()];
  }
  return (user.facultyProfile?.mentoredStudents ?? [])
    .map((s) => ({ ...s.user, about: `Mentee · Division ${s.division}` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Get all conversations for a user.
 * Returns the most recent message from each unique conversation partner.
 */
export async function getConversations(userId: string) {
  // Get all messages where the user is either sender or receiver
  const messages = await ChatMessage.find({
    $or: [{ senderId: userId }, { receiverId: userId }],
  })
    .sort({ createdAt: -1 })
    .lean();

  // Group by conversation partner and pick the latest message
  const conversationMap = new Map<string, any>();

  for (const msg of messages) {
    const partnerId = msg.senderId === userId ? msg.receiverId : msg.senderId;
    if (!conversationMap.has(partnerId)) {
      // Count unread messages in this conversation
      const unreadCount = await ChatMessage.countDocuments({
        senderId: partnerId,
        receiverId: userId,
        isRead: false,
      });

      conversationMap.set(partnerId, {
        partnerId,
        lastMessage: msg.content,
        lastMessageAt: msg.createdAt,
        isLastMessageMine: msg.senderId === userId,
        unreadCount,
      });
    }
  }

  // Fetch partner names from PostgreSQL
  const partnerIds = Array.from(conversationMap.keys());
  const partners = await prisma.user.findMany({
    where: { id: { in: partnerIds } },
    select: { id: true, name: true, email: true, role: true },
  });

  const partnerMap = new Map(partners.map((p) => [p.id, p]));

  return Array.from(conversationMap.values()).map((conv) => ({
    ...conv,
    partner: partnerMap.get(conv.partnerId) || {
      id: conv.partnerId,
      name: "Unknown User",
      email: "",
      role: "UNKNOWN",
    },
  }));
}

/**
 * Get message history between two users, paginated.
 */
export async function getMessages(
  userId: string,
  otherUserId: string,
  limit: number = 50,
  before?: string
) {
  const query: any = {
    $or: [
      { senderId: userId, receiverId: otherUserId },
      { senderId: otherUserId, receiverId: userId },
    ],
  };

  if (before) {
    query.createdAt = { $lt: new Date(before) };
  }

  const messages = await ChatMessage.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  // Reverse to get chronological order
  return messages.reverse().map((msg) => ({
    id: msg._id,
    senderId: msg.senderId,
    receiverId: msg.receiverId,
    content: msg.content,
    isRead: msg.isRead,
    isMine: msg.senderId === userId,
    createdAt: msg.createdAt,
  }));
}

/**
 * Send a new message.
 */
export async function sendMessage(
  senderId: string,
  receiverId: string,
  content: string
) {
  if (typeof content !== "string" || !content.trim()) {
    throw Object.assign(new Error("Message content cannot be empty"), { statusCode: 400 });
  }
  if (content.length > MAX_MESSAGE_LENGTH) throw httpError(400, `Messages can have at most ${MAX_MESSAGE_LENGTH} characters`);

  const [sender, receiver] = await Promise.all(
    [senderId, receiverId].map((id) =>
      prisma.user.findUnique({ where: { id: String(id) }, select: { id: true, name: true, role: true } })
    )
  );
  if (!sender || !receiver) throw httpError(404, "Recipient not found");
  await assertMayMessage(sender, receiver);

  const message = await ChatMessage.create({
    senderId,
    receiverId,
    content: content.trim(),
    isRead: false,
  });

  // One notification per conversation until it is read, not one per message
  const link = chatLink(receiver.role, sender.id);
  const waiting = await prisma.notification.count({ where: { userId: receiver.id, link, readAt: null } });
  if (waiting === 0) {
    await notify([{ userId: receiver.id, type: "info", title: "New message", message: `${sender.name} sent you a message`, link }]);
  }

  return {
    id: message._id,
    senderId: message.senderId,
    receiverId: message.receiverId,
    content: message.content,
    isRead: message.isRead,
    isMine: true,
    createdAt: message.createdAt,
  };
}

/**
 * Mark all messages from a specific sender as read.
 */
export async function markAsRead(userId: string, otherUserId: string) {
  const result = await ChatMessage.updateMany(
    {
      senderId: otherUserId,
      receiverId: userId,
      isRead: false,
    },
    { isRead: true }
  );

  const reader = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
  await prisma.notification.updateMany({
    where: { userId, link: chatLink(reader.role, otherUserId), readAt: null },
    data: { readAt: new Date() },
  });

  return { markedAsRead: result.modifiedCount };
}

/**
 * Get total unread message count for a user.
 */
export async function getUnreadCount(userId: string) {
  const count = await ChatMessage.countDocuments({
    receiverId: userId,
    isRead: false,
  });
  return { unreadCount: count };
}

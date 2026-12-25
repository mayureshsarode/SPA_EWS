import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../config/prisma";
import { JWT_SECRET } from "../lib/jwt-secret";
import { asyncHandler } from "./error-handler";
import { StaffRole, staffRole } from "../services/access.service";

export interface JwtPayload {
  userId: string;
  role: string;
  departmentId: string;
  staffRole: StaffRole | null; // read from the database, so a change of role counts at once
}

// Extend Express Request to carry our user
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

const RECHECK_MS = 60_000;
type Account = Pick<JwtPayload, "role" | "departmentId" | "staffRole">;
const activeUsers = new Map<string, { until: number; account: Account }>();

/** Forgets what is known about this account, or all of them, so a change counts at once. */
export function recheckAccount(userId?: string) {
  if (userId) activeUsers.delete(userId);
  else activeUsers.clear();
}

/** A session lasts a day, but the account may be deactivated, hidden or given another role in between. */
async function activeAccount(userId: string): Promise<Account | null> {
  const now = Date.now();
  const known = activeUsers.get(userId);
  if (known && known.until > now) return known.account;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true, departmentId: true, deactivatedAt: true,
      department: { select: { active: true } },
      facultyProfile: { select: { adminRole: true } },
    },
  });
  if (!user || user.deactivatedAt || !(user.department.active || user.role === "SUPER_ADMIN")) return null;
  const account = { role: user.role, departmentId: user.departmentId, staffRole: staffRole(user) };
  if (activeUsers.size > 5000) activeUsers.clear();
  activeUsers.set(userId, { until: now + RECHECK_MS, account });
  return account;
}

/**
 * Verifies the JWT from the `token` cookie or Authorization header and attaches
 * the decoded payload to `req.user`.
 */
export const authenticate = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : null;
  const token = req.cookies?.token || bearerToken;

  if (!token) {
    res.status(401).json({ success: false, message: "Not authenticated" });
    return;
  }

  let userId: string | null = null;
  try {
    userId = (jwt.verify(token, JWT_SECRET) as { userId: string }).userId;
  } catch {}
  const account = userId && (await activeAccount(userId));
  if (!userId || !account) {
    res.status(401).json({ success: false, message: "Invalid or expired token" });
    return;
  }
  req.user = { userId, ...account };
  next();
});

import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../config/prisma";
import { JWT_SECRET } from "../lib/jwt-secret";
import { asyncHandler } from "./error-handler";

export interface JwtPayload {
  userId: string;
  role: string;
  departmentId: string;
  adminRole?: string; // DEPARTMENT_ADMIN, SUPER_ADMIN, NONE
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
const activeUsers = new Map<string, number>(); // user id → when to look again

/** Forgets that this account was active, so a deactivated user is signed out at once. */
export function recheckAccount(userId: string) {
  activeUsers.delete(userId);
}

/** A session lasts a day, but the account may be deactivated or deleted in between. */
async function isActive(userId: string) {
  const now = Date.now();
  if ((activeUsers.get(userId) ?? 0) > now) return true;
  if ((await prisma.user.count({ where: { id: userId, deactivatedAt: null } })) === 0) return false;
  if (activeUsers.size > 5000) activeUsers.clear();
  activeUsers.set(userId, now + RECHECK_MS);
  return true;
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

  let user: JwtPayload | null = null;
  try {
    user = jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch {}
  if (!user || !(await isActive(user.userId))) {
    res.status(401).json({ success: false, message: "Invalid or expired token" });
    return;
  }
  req.user = user;
  next();
});

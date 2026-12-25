import { Request, Response, NextFunction } from "express";
import type { StaffRole } from "../services/access.service";

/**
 * Factory that creates a middleware restricting access
 * to the listed roles only.
 *
 * Usage: `router.get("/admin/stats", roleGuard("ADMIN", "SUPER_ADMIN"), handler)`
 */
export function roleGuard(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ success: false, message: "Not authenticated" });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }

    next();
  };
}

/** Like roleGuard, but tells an HOD from a teacher and a super admin from a department admin. */
export function staffGuard(...allowed: StaffRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.staffRole || !allowed.includes(req.user.staffRole)) {
      res.status(403).json({ success: false, message: "Your role does not include this" });
      return;
    }
    next();
  };
}

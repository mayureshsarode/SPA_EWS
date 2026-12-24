import { Request, Response, NextFunction } from "express";

/**
 * Wraps an async route handler so that any thrown errors
 * are forwarded to Express's error‑handling middleware.
 */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Global error handler — catches everything that falls through.
 */
export function globalErrorHandler(
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  const { statusCode, message } = describeError(err);

  // Full details go to the server log only, never to the client
  console.error("❌ Server Error:", statusCode >= 500 ? err : err.message);

  res.status(statusCode).json({ success: false, message });
}

/** Maps known library errors to a client-safe status and message. */
export function describeError(err: any): { statusCode: number; message: string } {
  if (err?.name === "MulterError") {
    return { statusCode: err.code === "LIMIT_FILE_SIZE" ? 413 : 400, message: err.message };
  }
  if (err?.code === "P2002") return { statusCode: 409, message: "A record with these details already exists" };
  if (err?.code === "P2025") return { statusCode: 404, message: "Record not found" };
  if (err?.code === "P2003") return { statusCode: 409, message: "This record is linked to other data" };
  if (err?.name === "PrismaClientValidationError") {
    return { statusCode: 400, message: "Invalid request data" };
  }

  const statusCode = err?.statusCode || err?.status || 500;
  if (statusCode >= 500 && !err?.statusCode) return { statusCode, message: "Internal Server Error" };
  return { statusCode, message: err.message || "Internal Server Error" };
}

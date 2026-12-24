import { httpError } from "./http-error";

export const PASSWORD_MIN_LENGTH = 8;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

// Kept in memory: one server runs the backend, and a restart only clears the counters
const failures = new Map<string, { count: number; until: number }>();

/** Refuses the attempt while the account is locked. Unknown emails lock too, so nothing is revealed. */
export function assertNotLocked(email: string, now = Date.now()) {
  const entry = failures.get(email);
  if (!entry) return;
  if (now >= entry.until) {
    failures.delete(email);
  } else if (entry.count >= MAX_FAILURES) {
    const minutes = Math.ceil((entry.until - now) / 60000);
    throw httpError(429, `Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
}

/** Counts a wrong attempt. The fifth one within 15 minutes locks the account for 15 minutes. */
export function recordFailure(email: string, now = Date.now()) {
  for (const [key, entry] of failures) if (now >= entry.until) failures.delete(key);
  const count = (failures.get(email)?.count ?? 0) + 1;
  failures.set(email, { count, until: now + LOCK_MS });
}

export function clearFailures(email: string) {
  failures.delete(email);
}

export function assertStrongPassword(password: unknown) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    throw httpError(400, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
}

import { httpError } from "./http-error";

/** Today's date at the college, whatever time zone the server runs in. */
export function today(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Turns "2026-12-24" into the value stored in a date column. */
export function parseDate(value: unknown, field: string): Date {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // The second check catches dates like 2026-02-31, which would roll over to March
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, `${field} must be a date like 2026-12-24`);
  }
  return date;
}

export function dateText(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

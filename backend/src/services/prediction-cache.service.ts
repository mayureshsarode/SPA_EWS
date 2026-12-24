import type { Prisma } from "@prisma/client";
import prisma from "../config/prisma";

/** Results saved before this moment used an older calculation. Move it forward when the calculation changes. */
const CALCULATION_CHANGED_AT = new Date("2026-12-24T08:00:00Z");

/**
 * Marks saved predictions as out of date, so they are recalculated the next time they are needed.
 * Call this after changing anything the prediction depends on.
 */
export async function markPredictionsStale(where: Prisma.StudentProfileWhereInput) {
  const students = await prisma.studentProfile.findMany({
    where: { AND: [where, { mlUpdatedAt: { not: null } }] }, // the rest are already marked
    select: { id: true },
  });
  if (students.length === 0) return;
  const ids = students.map((s) => s.id);
  // Rows are locked in a fixed order: teachers of the same class often save at the same
  // moment, and locking in different orders would make those saves fail with a deadlock
  await prisma.$executeRaw`
    UPDATE "StudentProfile" SET "mlUpdatedAt" = NULL WHERE id IN (
      SELECT id FROM "StudentProfile" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE
    )`;
}

export function isPredictionFresh(s: { mlRiskLevel: string | null; mlUpdatedAt: Date | null }): boolean {
  return !!s.mlRiskLevel && !!s.mlUpdatedAt && s.mlUpdatedAt >= CALCULATION_CHANGED_AT;
}

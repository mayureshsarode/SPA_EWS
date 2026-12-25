import type { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { lowIn, riskStatus, Thresholds } from "../lib/risk";

/**
 * Rewrites the saved semester records of these students and marks their predictions as out of date.
 * Call it in the same transaction as every change to marks, attendance, enrolments or semester,
 * so that a dashboard can never show figures that differ from the marks behind them.
 */
export async function refreshStudents(tx: Prisma.TransactionClient, studentIds: string[]) {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return;
  await tx.$executeRaw`SELECT refresh_semester_records(${ids}::text[])`; // also locks the students
  await tx.$executeRaw`UPDATE "StudentProfile" SET "mlUpdatedAt" = NULL WHERE id = ANY(${ids}::text[]) AND "mlUpdatedAt" IS NOT NULL`;
}

/** Prisma selection of the saved figures that currentSummary() needs. */
export const CURRENT_RECORD = {
  where: { isCurrent: true },
  select: { attendance: true, marks: true },
} as const;

/** The student's overall figures, like summarizeStudent() but from the saved record. */
export function currentSummary(records: { attendance: number; marks: number | null }[], thresholds: Thresholds) {
  // A student without any course has no record, and nothing to worry about yet
  const { attendance, marks } = records[0] ?? { attendance: 100, marks: null };
  return { attendance, marks, status: riskStatus(attendance, marks, thresholds), lowIn: lowIn(attendance, marks, thresholds) };
}

/** The figures of every student who has a course, for the dashboards of a department or the college. */
export async function getAllSummaries(thresholds: Thresholds, departmentId: string | null) {
  const rows = await prisma.$queryRaw<{ departmentId: string; semester: number; attendance: number; marks: number | null }[]>`
    SELECT u."departmentId", r.semester, r.attendance, r.marks
    FROM "SemesterRecord" r
    JOIN "StudentProfile" s ON s.id = r."studentId"
    JOIN "User" u ON u.id = s."userId"
    JOIN "Department" d ON d.id = u."departmentId"
    WHERE r."isCurrent" AND u."deactivatedAt" IS NULL AND d.active
      AND (${departmentId}::text IS NULL OR d.id = ${departmentId})`;
  return rows.map((r) => ({ ...r, status: riskStatus(r.attendance, r.marks, thresholds) }));
}

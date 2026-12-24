import { Prisma } from "@prisma/client";
import prisma from "../config/prisma";
import { csvRow } from "../lib/csv";
import { dateText, today } from "../lib/dates";
import { httpError } from "../lib/http-error";
import { CIE_TESTS, summarizeStudent } from "../lib/risk";
import { getDepartmentScope } from "./access.service";
import { getThresholds } from "./config.service";

const TITLES: Record<string, string> = {
  SUMMARY: "Department summary",
  DEFAULTERS: "Students needing attention",
  FOLLOW_UPS: "Mentor follow-ups and results",
};

async function studentSummaries(scope: string | null) {
  const [students, thresholds] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { courseEnrollments: { some: {} }, user: scope ? { departmentId: scope } : {} },
      include: {
        user: { select: { name: true, department: { select: { name: true, code: true } } } },
        mentor: { include: { user: { select: { name: true } } } },
        courseEnrollments: { include: { offering: true, cieAssessments: CIE_TESTS } },
      },
      orderBy: { prnNumber: "asc" },
    }),
    getThresholds(),
  ]);
  return students.map((s) => ({ ...s, summary: summarizeStudent(s.courseEnrollments, s.currentSemester, thresholds) }));
}

const average = (values: number[]) =>
  values.length ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) : null;

async function buildSummary(scope: string | null) {
  const departments = new Map<string, Awaited<ReturnType<typeof studentSummaries>>>();
  for (const s of await studentSummaries(scope)) {
    const name = s.user.department.name;
    departments.set(name, [...(departments.get(name) ?? []), s]);
  }
  const rows = [...departments].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => {
    const count = (status: string) => list.filter((s) => s.summary.status === status).length;
    const marks = list.map((s) => s.summary.marks).filter((m) => m !== null);
    return csvRow([
      name, list.length, count("safe"), count("warning"), count("critical"),
      average(list.map((s) => s.summary.attendance)), average(marks) ?? "Not entered",
    ]);
  });
  return ["Department,Students,Safe,Warning,Critical,Average attendance %,Average CIE %", ...rows];
}

async function buildDefaulters(scope: string | null) {
  const rows = (await studentSummaries(scope))
    .filter((s) => s.summary.status !== "safe")
    .sort((a, b) => a.summary.status.localeCompare(b.summary.status)) // critical before warning
    .map((s) => csvRow([
      s.prnNumber, s.user.name, s.user.department.code, s.currentSemester, s.division,
      s.summary.attendance, s.summary.marks ?? "Not entered", s.summary.status, s.mentor?.user.name ?? "Not assigned",
    ]));
  return ["PRN,Student,Department,Semester,Division,Attendance %,CIE %,Status,Mentor", ...rows];
}

async function buildFollowUps(scope: string | null) {
  const where: Prisma.FollowUpWhereInput = scope ? { student: { user: { departmentId: scope } } } : {};
  const list = await prisma.followUp.findMany({
    where,
    include: {
      createdBy: { select: { name: true } },
      student: { select: { prnNumber: true, user: { select: { name: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  // The mentor's notes stay private to the staff responsible for the student
  const rows = list.map((f) => csvRow([
    dateText(f.createdAt), f.student.prnNumber, f.student.user.name, f.createdBy?.name ?? "Former staff member", f.action,
    f.attendanceBefore, f.attendanceAfter, f.marksBefore, f.marksAfter, f.statusBefore, f.statusAfter, f.outcome,
  ]));
  return [
    "Date,PRN,Student,Mentor,Action,Attendance before %,Attendance after %,CIE before %,CIE after %,Status before,Status after,Result",
    ...rows,
  ];
}

const BUILDERS: Record<string, (scope: string | null) => Promise<string[]>> = {
  SUMMARY: buildSummary,
  DEFAULTERS: buildDefaulters,
  FOLLOW_UPS: buildFollowUps,
};

export async function getReports(userId: string) {
  const scope = await getDepartmentScope(userId);
  const reports = await prisma.report.findMany({
    where: scope ? { departmentId: scope } : {},
    include: { createdBy: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return reports.map((r) => ({
    id: r.id,
    title: r.title,
    type: r.type,
    date: r.createdAt,
    generatedBy: r.createdBy?.name ?? "Former staff member",
    fileSize: `${Math.max(1, Math.round(Buffer.byteLength(r.content) / 1024))} KB`,
  }));
}

/** Builds the report from today's data and keeps a copy, so it can be compared with a later one. */
export async function generateReport(userId: string, type: unknown) {
  if (typeof type !== "string" || !Object.keys(BUILDERS).includes(type)) throw httpError(400, `type must be one of ${Object.keys(BUILDERS).join(", ")}`);
  const scope = await getDepartmentScope(userId);
  const lines = await BUILDERS[type](scope);
  const report = await prisma.report.create({
    data: {
      type,
      title: `${TITLES[type]} - ${today()}`,
      departmentId: scope,
      content: lines.join("\n"),
      createdById: userId,
    },
  });
  await prisma.auditLog.create({
    data: { action: "REPORT_GENERATED", entityType: "Report", entityId: report.id, userId, details: JSON.stringify({ type }) },
  });
  return { id: report.id, title: report.title, rows: lines.length - 1 };
}

export async function getReportFile(userId: string, reportId: string) {
  const scope = await getDepartmentScope(userId);
  const report = await prisma.report.findUnique({ where: { id: reportId } });
  if (!report || (scope && report.departmentId !== scope)) throw httpError(404, "Report not found");
  return report.content;
}

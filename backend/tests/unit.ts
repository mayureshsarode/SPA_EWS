import { test } from "node:test";
import assert from "node:assert/strict";
import { attendancePercent, cieScore, riskStatus, suggestOutcome, summarizeStudent } from "../src/lib/risk";
import { spawnSync } from "node:child_process";
import { parseDate } from "../src/lib/dates";
import { assertNotLocked, assertStrongPassword, clearFailures, recordFailure } from "../src/lib/login-guard";
import { redactPersonal } from "../src/lib/redact";
import { csvCell, csvRow } from "../src/lib/csv";
import { httpError } from "../src/lib/http-error";
import { describeError } from "../src/middleware/error-handler";

test("CIE counts only the tests entered so far", () => {
  const e = (tests: (number | null)[], cieMarks: number | null = null) => ({
    cieMarks, cieAssessments: tests.map((marksObtained) => ({ marksObtained })),
  });
  assert.equal(cieScore(e([39])), 78); // 39 of 50
  assert.equal(cieScore(e([39, 21])), 60); // 60 of 100
  assert.equal(cieScore(e([50, 50, 50])), 100);
  assert.equal(cieScore(e([39, null, null])), 78); // blank tests are left out
  assert.equal(cieScore(e([39, 0])), 39); // absent is entered as 0 and counts
  assert.equal(cieScore(e([0])), 0);
  assert.equal(cieScore(e([])), null);
  assert.equal(cieScore(e([null])), null);
  assert.equal(cieScore(e([], 90)), 60); // older record holding only the total
});

test("duty leave and exemptions are left out of the lecture count", () => {
  const e = (lecturesAttended: number, dutyLeavesGranted = 0, exemptedLectures = 0) => ({ lecturesAttended, dutyLeavesGranted, exemptedLectures });
  assert.equal(attendancePercent(e(28), 40), 70);
  assert.equal(attendancePercent(e(28, 4), 40), 78); // 28 of 36
  assert.equal(attendancePercent(e(28, 2, 2), 40), 78);
  assert.equal(attendancePercent(e(0, 5), 5), 100); // excused from everything
  assert.equal(attendancePercent(e(39, 3), 40), 100); // never above 100
  assert.equal(attendancePercent(e(0), 0), 100); // nothing held, nothing missed
  assert.equal(attendancePercent(e(23), 40), 58); // exactly 57.5
});

test("risk rule at its edges, following the admin's limits", () => {
  const t = { attendance_threshold: 75, marks_threshold: 60 };
  assert.equal(riskStatus(75, 60, t), "safe");
  assert.equal(riskStatus(74, 60, t), "warning");
  assert.equal(riskStatus(75, 59, t), "warning");
  assert.equal(riskStatus(60, 40, t), "warning");
  assert.equal(riskStatus(59, 100, t), "critical");
  assert.equal(riskStatus(100, 39, t), "critical");
  assert.equal(riskStatus(80, null, t), "safe"); // no test yet: attendance decides
  assert.equal(riskStatus(59, null, t), "critical");
  assert.equal(riskStatus(80, 60, { ...t, attendance_threshold: 85 }), "warning");
});

test("only the current semester counts, unless it has no courses yet", () => {
  const t = { attendance_threshold: 75, marks_threshold: 60 };
  const course = (semester: number, lecturesAttended: number, cieMarks: number) => ({
    lecturesAttended, cieMarks, cieAssessments: [], offering: { semester, lecturesConducted: 40 },
  });
  const list = [course(3, 40, 150), course(4, 20, 45)];
  assert.deepEqual(summarizeStudent(list, 4, t), { attendance: 50, marks: 30, status: "critical" });
  assert.deepEqual(summarizeStudent(list, 5, t), { attendance: 75, marks: 65, status: "safe" });
  // A course without lectures or marks does not change the averages
  const notStarted = { lecturesAttended: 0, cieMarks: null, cieAssessments: [], offering: { semester: 4, lecturesConducted: 0 } };
  assert.deepEqual(summarizeStudent([...list, notStarted], 4, t), { attendance: 50, marks: 30, status: "critical" });
  assert.deepEqual(summarizeStudent([notStarted], 4, t), { attendance: 100, marks: null, status: "safe" });
});

test("CSV cells escape quotes and commas, and neutralise formulas", () => {
  assert.equal(csvCell('A "B", C'), '"A ""B"", C"');
  assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell(null), '""');
  assert.equal(csvRow(["a", 1, undefined]), '"a",1,""');
});

test("errors map to the right status without leaking internals", () => {
  assert.deepEqual(describeError(httpError(403, "No")), { statusCode: 403, message: "No" });
  assert.equal(describeError({ code: "P2025", message: "secret" }).statusCode, 404);
  assert.equal(describeError({ code: "P2002", message: "secret" }).statusCode, 409);
  assert.equal(describeError({ name: "PrismaClientValidationError", message: "secret" }).message, "Invalid request data");
  assert.equal(describeError({ name: "MulterError", code: "LIMIT_FILE_SIZE", message: "File too large" }).statusCode, 413);
  assert.deepEqual(describeError(new Error("secret")), { statusCode: 500, message: "Internal Server Error" });
});

test("an account locks after five wrong attempts and opens again later", () => {
  const start = 1_000_000;
  const attempt = (now: number) => {
    assertNotLocked("a@b.c", now);
    recordFailure("a@b.c", now);
  };
  for (let i = 0; i < 5; i++) attempt(start);
  assert.throws(() => attempt(start + 60_000), /Try again in 14 minutes/);
  assert.doesNotThrow(() => assertNotLocked("other@b.c", start));
  assert.doesNotThrow(() => attempt(start + 15 * 60_000));
  clearFailures("a@b.c");
});

test("passwords need at least eight characters", () => {
  assert.throws(() => assertStrongPassword("1234567"));
  assert.throws(() => assertStrongPassword(undefined));
  assert.doesNotThrow(() => assertStrongPassword("12345678"));
});

test("the AMCAT text keeps the scores and loses the identity", () => {
  const text = [
    "Candidate Name: Dev R. Kulkarni", "PRN 12310987 | dev.kulkarni@example.edu | +91 98765 43210",
    "Kulkarni scored well. Development skills are strong.", "Logical Ability: 54/100", "Quantitative Ability 74", "Computer Programming 75/100",
  ].join("\n");
  const result = redactPersonal(text, { name: "Dev Kulkarni", prn: "12310987" });
  assert.doesNotMatch(result, /kulkarni|12310987|98765|example\.edu|\bDev\b/i);
  assert.match(result, /Development skills are strong/);
  assert.match(result, /Logical Ability: 54\/100\nQuantitative Ability 74\nComputer Programming 75\/100/);
});

test("follow-up results are suggested from the figures", () => {
  const f = (attendance: number, marks: number | null, status: string) => ({ attendance, marks, status });
  assert.equal(suggestOutcome(f(58, 45, "critical"), f(66, 45, "warning")), "IMPROVED");
  assert.equal(suggestOutcome(f(76, 62, "safe"), f(80, 58, "warning")), "WORSE");
  assert.equal(suggestOutcome(f(65, 50, "warning"), f(66, 51, "warning")), "NO_CHANGE");
  assert.equal(suggestOutcome(f(65, null, "warning"), f(70, 55, "warning")), "IMPROVED");
});

test("dates must be real", () => {
  assert.equal(parseDate("2026-12-24", "date").toISOString(), "2026-12-24T00:00:00.000Z");
  for (const bad of ["2026-02-31", "24-12-2026", "", undefined, "2026-12-24T10:00"]) assert.throws(() => parseDate(bad, "date"));
});

test("data scripts refuse a database on another computer", () => {
  const run = (url: string, extra = {}) =>
    spawnSync(process.execPath, ["prisma/guard.js"], { env: { ...process.env, DATABASE_URL: url, ALLOW_SEED_ON: "", ...extra } }).status;
  assert.equal(run("postgresql://u:p@db.example.com:5432/x"), 1);
  assert.equal(run("postgresql://u:p@localhost:5432/x?host=db.example.com"), 1);
  assert.equal(run("not a url"), 1);
  assert.equal(run("postgresql://u:p@localhost:5432/x"), 0);
  assert.equal(run("postgresql://u:p@db.example.com:5432/x", { ALLOW_SEED_ON: "db.example.com" }), 0);
});

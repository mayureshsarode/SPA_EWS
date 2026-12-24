import { test } from "node:test";
import assert from "node:assert/strict";
import { attendancePercent, normalizeCie, riskStatus, summarizeStudent } from "../src/lib/risk";
import { csvCell, csvRow } from "../src/lib/csv";
import { httpError } from "../src/lib/http-error";
import { describeError } from "../src/middleware/error-handler";

test("normalizeCie converts the 0-150 total to 0-100", () => {
  assert.equal(normalizeCie(150), 100);
  assert.equal(normalizeCie(90), 60);
  assert.equal(normalizeCie(0), 0);
  assert.equal(normalizeCie(null), 0);
});

test("duty leave and exemptions are left out of the lecture count", () => {
  const e = (lecturesAttended: number, dutyLeavesGranted = 0, exemptedLectures = 0) => ({ lecturesAttended, dutyLeavesGranted, exemptedLectures });
  assert.equal(attendancePercent(e(28), 40), 70);
  assert.equal(attendancePercent(e(28, 4), 40), 78); // 28 of 36
  assert.equal(attendancePercent(e(28, 2, 2), 40), 78);
  assert.equal(attendancePercent(e(0, 5), 5), 100); // excused from everything
  assert.equal(attendancePercent(e(39, 3), 40), 100); // never above 100
  assert.equal(attendancePercent(e(0), 0), 0);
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
  assert.equal(riskStatus(80, 60, { ...t, attendance_threshold: 85 }), "warning");
});

test("only the current semester counts, unless it has no courses yet", () => {
  const t = { attendance_threshold: 75, marks_threshold: 60 };
  const course = (semester: number, lecturesAttended: number, cieMarks: number) => ({
    lecturesAttended, cieMarks, offering: { semester, lecturesConducted: 40 },
  });
  const list = [course(3, 40, 150), course(4, 20, 45)];
  assert.deepEqual(summarizeStudent(list, 4, t), { attendance: 50, marks: 30, status: "critical" });
  assert.deepEqual(summarizeStudent(list, 5, t), { attendance: 75, marks: 65, status: "safe" });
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

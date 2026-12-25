/** CourseEnrollment.cieMarks holds the sum of three CIE tests of 50 marks each. */
export const CIE_TEST_MAX = 50;
export const CIE_TOTAL_MAX = CIE_TEST_MAX * 3;

/** Prisma selection of the test marks that cieScore() needs. */
export const CIE_TESTS = { select: { marksObtained: true } } as const;

interface CieMarks {
  cieMarks: number | null;
  cieAssessments: { marksObtained: number | null }[];
}

/**
 * CIE marks on the 0-100 scale used by all thresholds, counting only the tests entered so far.
 * A test not held yet is left blank, and an absent student is entered as 0.
 * Returns null when nothing has been entered.
 */
export function cieScore(e: CieMarks): number | null {
  const tests = e.cieAssessments.filter((t) => t.marksObtained !== null);
  if (tests.length > 0) {
    const obtained = tests.reduce((sum, t) => sum + t.marksObtained!, 0);
    return Math.round((obtained * 100) / (tests.length * CIE_TEST_MAX));
  }
  // Older records hold only the total of all three tests
  return e.cieMarks ? Math.round((e.cieMarks * 100) / CIE_TOTAL_MAX) : null;
}

interface AttendanceCounts {
  lecturesAttended: number;
  dutyLeavesGranted?: number;
  exemptedLectures?: number;
}

/**
 * Attendance percentage. A lecture missed on duty leave or exemption counts as neither
 * present nor absent, so it is removed from the number of lectures.
 */
export function attendancePercent(e: AttendanceCounts, lecturesConducted: number | null | undefined): number {
  const conducted = lecturesConducted || 0;
  if (conducted <= 0) return 100; // no lecture held yet, so none missed
  const counted = conducted - (e.dutyLeavesGranted || 0) - (e.exemptedLectures || 0);
  if (counted <= 0) return 100; // excused from every lecture held
  // Multiply first: 23 / 40 * 100 gives 57.49..., which would round down
  return Math.min(100, Math.round((e.lecturesAttended * 100) / counted));
}

export type RiskStatus = "safe" | "warning" | "critical";
export interface Thresholds {
  attendance_threshold: number;
  marks_threshold: number;
}

/** What puts a student at risk, in words. */
export const lowIn = (attendance: number, marks: number | null, t: Thresholds) => [
  ...(attendance < t.attendance_threshold ? ["attendance"] : []),
  ...(marks !== null && marks < t.marks_threshold ? ["marks"] : []),
];

const ATTENDANCE_CRITICAL_GAP = 15;
const MARKS_CRITICAL_GAP = 20;

/** The official risk rule. Marks are ignored until the first test is entered. Every screen, alert and export must use this function. */
export function riskStatus(attendance: number, marks: number | null, t: Thresholds): RiskStatus {
  if (
    attendance < t.attendance_threshold - ATTENDANCE_CRITICAL_GAP ||
    (marks !== null && marks < t.marks_threshold - MARKS_CRITICAL_GAP)
  ) return "critical";
  if (attendance < t.attendance_threshold || (marks !== null && marks < t.marks_threshold)) return "warning";
  return "safe";
}

interface EnrollmentForRisk extends AttendanceCounts, CieMarks {
  offering: { semester?: number; lecturesConducted: number } | null;
}

/** Current-semester enrolments, or all of them when the current semester has none yet. */
export function currentEnrollments<T extends { offering: { semester?: number } | null }>(
  enrollments: T[],
  currentSemester: number | null | undefined
): T[] {
  const withOffering = enrollments.filter((e) => e.offering);
  const current = withOffering.filter((e) => e.offering!.semester === currentSemester);
  return current.length > 0 ? current : withOffering;
}

const average = (values: number[]) => Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);

/** A student's overall attendance, marks and official risk status. */
export function summarizeStudent(
  enrollments: EnrollmentForRisk[],
  currentSemester: number | null | undefined,
  thresholds: Thresholds
) {
  const used = currentEnrollments(enrollments, currentSemester);
  const started = used.filter((e) => e.offering!.lecturesConducted > 0);
  const scores = used.map(cieScore).filter((score) => score !== null);
  const attendance = started.length
    ? average(started.map((e) => attendancePercent(e, e.offering!.lecturesConducted)))
    : 100;
  const marks = scores.length ? average(scores) : null;
  return { attendance, marks, status: riskStatus(attendance, marks, thresholds) };
}

const STATUS_ORDER = ["critical", "warning", "safe"];
const REAL_CHANGE = 3; // points; smaller movements are normal from one lecture to the next

interface Figures {
  attendance: number;
  marks: number | null;
  status: string;
}

/** Compares a student before and after a mentor's action. The mentor confirms or changes the result. */
export function suggestOutcome(before: Figures, after: Figures): "IMPROVED" | "NO_CHANGE" | "WORSE" {
  const attendance = after.attendance - before.attendance;
  const marks = before.marks !== null && after.marks !== null ? after.marks - before.marks : 0;
  if (after.status !== before.status) {
    return STATUS_ORDER.indexOf(after.status) > STATUS_ORDER.indexOf(before.status) ? "IMPROVED" : "WORSE";
  }
  const change = attendance + marks;
  return change >= REAL_CHANGE ? "IMPROVED" : change <= -REAL_CHANGE ? "WORSE" : "NO_CHANGE";
}

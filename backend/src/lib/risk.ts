/** CourseEnrollment.cieMarks holds the sum of three CIE tests of 50 marks each. */
export const CIE_TEST_MAX = 50;
export const CIE_TOTAL_MAX = CIE_TEST_MAX * 3;

/** Converts the stored cumulative CIE total (0-150) to the 0-100 scale used by all thresholds. */
export function normalizeCie(rawTotal: number | null | undefined): number {
  return Math.round(((rawTotal || 0) * 100) / CIE_TOTAL_MAX);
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
  if (conducted <= 0) return 0;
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

const ATTENDANCE_CRITICAL_GAP = 15;
const MARKS_CRITICAL_GAP = 20;

/** The official risk rule. Every screen, alert and export must use this function. */
export function riskStatus(attendance: number, marks: number, t: Thresholds): RiskStatus {
  if (
    attendance < t.attendance_threshold - ATTENDANCE_CRITICAL_GAP ||
    marks < t.marks_threshold - MARKS_CRITICAL_GAP
  ) return "critical";
  if (attendance < t.attendance_threshold || marks < t.marks_threshold) return "warning";
  return "safe";
}

interface EnrollmentForRisk extends AttendanceCounts {
  cieMarks: number | null;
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

/** A student's overall attendance, marks and official risk status. */
export function summarizeStudent(
  enrollments: EnrollmentForRisk[],
  currentSemester: number | null | undefined,
  thresholds: Thresholds
) {
  const used = currentEnrollments(enrollments, currentSemester);
  const count = used.length || 1;
  const attendance = Math.round(
    used.reduce((sum, e) => sum + attendancePercent(e, e.offering!.lecturesConducted), 0) / count
  );
  const marks = Math.round(used.reduce((sum, e) => sum + normalizeCie(e.cieMarks), 0) / count);
  return { attendance, marks, status: riskStatus(attendance, marks, thresholds) };
}

import prisma from "../config/prisma";
import { csvRow } from "../lib/csv";
import { attendancePercent, CIE_TESTS, cieScore, riskStatus } from "../lib/risk";
import { ACTIVE_STUDENT, currentOfferings } from "./access.service";
import { getThresholds } from "./config.service";

export async function getFacultyAlerts(facultyUserId: string) {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { id: true, name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return [];

  const thresholds = await getThresholds();
  const alerts: any[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const attPct = attendancePercent(e, offering.lecturesConducted);
      const marks = cieScore(e);
      const name = e.student?.user?.name || "Unknown";

      if (attPct < thresholds.attendance_threshold) {
        alerts.push({
          id: `att-${e.id}`,
          type: riskStatus(attPct, 100, thresholds),
          category: "attendance",
          title: `Low Attendance — ${name}`,
          message: `${name}'s attendance in ${offering.course.name} is ${attPct}%`,
          studentId: e.student?.user?.id,
          course: offering.course.name,
          value: attPct,
        });
      }
      if (marks !== null && marks < thresholds.marks_threshold) {
        alerts.push({
          id: `marks-${e.id}`,
          type: riskStatus(100, marks, thresholds),
          category: "marks",
          title: `Low CIE Marks — ${name}`,
          message: `${name}'s CIE marks in ${offering.course.name} are ${marks}/100`,
          studentId: e.student?.user?.id,
          course: offering.course.name,
          value: marks,
        });
      }
    }
  }

  return alerts.sort((a, b) => Number(b.type === "critical") - Number(a.type === "critical"));
}

export async function exportFacultyAttendanceCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: {
                include: { user: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,Attended,Conducted,Duty Leave / Exempted,Percentage";
  const rows: string[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const pct = attendancePercent(e, offering.lecturesConducted);
      const excused = e.dutyLeavesGranted + e.exemptedLectures;
      rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, e.lecturesAttended, offering.lecturesConducted, excused, `${pct}%`]));
    }
  }

  return [header, ...rows].join("\n");
}

export async function exportFacultyMarksCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,CIE Marks";
  const rows: string[] = [];

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, e.cieMarks ?? "N/A"]));
    }
  }

  return [header, ...rows].join("\n");
}

export async function exportDefaultersCSV(facultyUserId: string): Promise<string> {
  const profile = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    include: {
      courseOfferings: {
        where: await currentOfferings(facultyUserId),
        include: {
          course: true,
          enrollments: {
            where: { student: ACTIVE_STUDENT },
            include: {
              cieAssessments: CIE_TESTS,
              student: { include: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });

  if (!profile) return "No data found";

  const header = "Student,Course,Code,Attendance%,CIE Marks,Risk";
  const rows: string[] = [];

  const thresholds = await getThresholds();

  for (const offering of profile.courseOfferings) {
    for (const e of offering.enrollments) {
      const pct = attendancePercent(e, offering.lecturesConducted);
      const marks = cieScore(e);
      const status = riskStatus(pct, marks, thresholds);
      if (status !== "safe") {
        const risk = status.toUpperCase();
        rows.push(csvRow([e.student?.user?.name, offering.course.name, offering.course.courseCode, `${pct}%`, marks ?? "Not entered", risk]));
      }
    }
  }

  if (rows.length === 0) return [header, "No defaulters found"].join("\n");
  return [header, ...rows].join("\n");
}

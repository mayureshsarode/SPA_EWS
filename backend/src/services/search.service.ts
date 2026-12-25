import prisma from "../config/prisma";
import { ACTIVE_USER, getDepartmentScope, StaffRole, visibleStudents } from "./access.service";

const PER_GROUP = 5;

interface SearchResult {
  id: string;
  label: string;
  sublabel: string;
  route: string;
  category: "student" | "faculty" | "course" | "department";
}

/** Searches only what this user may open: a student never finds other students. */
export async function search(userId: string, role: StaffRole | null, query: unknown): Promise<SearchResult[]> {
  const q = typeof query === "string" ? query.trim() : "";
  if (q.length < 2) return [];
  // % and _ are wildcards in the database, so they are escaped to match only themselves
  const text = { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
  const courseMatch = { OR: [{ name: text }, { courseCode: text }] };

  if (role === null) {
    const offerings = await prisma.courseOffering.findMany({
      where: {
        enrollments: { some: { student: { userId } } },
        OR: [{ course: courseMatch }, { faculty: { user: { name: text } } }],
      },
      include: { course: true, faculty: { include: { user: { select: { id: true, name: true } } } } },
    });
    const matches = (value: string) => value.toLowerCase().includes(q.toLowerCase());
    const teachers = new Map(offerings.map((o) => [o.faculty.userId, o.faculty]));
    return [
      ...offerings
        .filter((o) => matches(o.course.name) || matches(o.course.courseCode))
        .map((o) => ({ id: o.id, label: o.course.name, sublabel: `${o.course.courseCode} · Semester ${o.semester}`, route: "/student/subjects", category: "course" as const })),
      ...[...teachers.values()]
        .filter((f) => matches(f.user.name))
        .map((f) => ({ id: f.userId, label: f.user.name, sublabel: f.designation, route: "/student/faculty", category: "faculty" as const })),
    ].slice(0, 2 * PER_GROUP);
  }

  const students = await prisma.studentProfile.findMany({
    where: { AND: [await visibleStudents(userId), { OR: [{ user: { name: text } }, { prnNumber: text }] }] },
    include: { user: { select: { name: true, department: { select: { code: true } } } } },
    orderBy: { user: { name: "asc" } },
    take: PER_GROUP,
  });
  const results: SearchResult[] = students.map((s) => ({
    id: s.userId,
    label: s.user.name,
    sublabel: `${s.user.department.code} · Sem ${s.currentSemester} · Div ${s.division} · ${s.prnNumber}`,
    route: `/faculty/student/${s.userId}`,
    category: "student",
  }));

  if (role === "TEACHER" || role === "HOD") {
    const offerings = await prisma.courseOffering.findMany({
      where: { faculty: { userId }, course: courseMatch },
      include: { course: true },
      take: PER_GROUP,
    });
    return [...results, ...offerings.map((o) => ({
      id: o.id, label: o.course.name, sublabel: `${o.course.courseCode} · Semester ${o.semester}`, route: "/faculty/attendance", category: "course" as const,
    }))];
  }

  const scope = await getDepartmentScope(userId);
  const inDepartment = { department: { active: true }, ...(scope !== null && { departmentId: scope }) };
  const [faculty, courses, departments] = await Promise.all([
    prisma.user.findMany({
      where: { ...ACTIVE_USER, role: "FACULTY", name: text, ...inDepartment },
      include: { department: true, facultyProfile: true },
      orderBy: { name: "asc" },
      take: PER_GROUP,
    }),
    prisma.course.findMany({
      where: { ...courseMatch, ...inDepartment },
      include: { department: true },
      orderBy: { name: "asc" },
      take: PER_GROUP,
    }),
    role === "SUPER_ADMIN"
      ? prisma.department.findMany({ where: { active: true, OR: [{ name: text }, { code: text }] }, take: PER_GROUP })
      : [],
  ]);
  return [
    ...results,
    ...faculty.map((f) => ({ id: f.id, label: f.name, sublabel: `${f.facultyProfile?.designation ?? "Faculty"} · ${f.department.code}`, route: `/admin/users?q=${encodeURIComponent(f.name)}`, category: "faculty" as const })),
    ...courses.map((c) => ({ id: c.id, label: c.name, sublabel: `${c.courseCode} · ${c.department.code}`, route: `/admin/courses?q=${encodeURIComponent(c.courseCode)}`, category: "course" as const })),
    ...departments.map((d) => ({ id: d.id, label: d.name, sublabel: `Department ${d.code}`, route: "/admin/departments", category: "department" as const })),
  ];
}

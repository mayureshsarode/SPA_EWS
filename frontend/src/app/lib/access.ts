import {
  BookOpen, Building2, CalendarCheck, CalendarDays, ClipboardList, FileBarChart, FileText, History, Home,
  LayoutDashboard, Layers, MessageSquare, Settings, Shield, SlidersHorizontal, UserCheck, Users,
} from "lucide-react";
import type { AuthUser } from "../contexts/auth-context";

/** What the signed-in person may do, as the server reports it. */
export interface Access {
  staffRole: "SUPER_ADMIN" | "DEPARTMENT_ADMIN" | "HOD" | "TEACHER" | null; // null = student
  isMentor: boolean;
  isCoordinator: boolean;
  teaches: boolean;
}

export type Allow = (access: Access) => boolean;

export const isStudent: Allow = (a) => a.staffRole === null;
export const isStaff: Allow = (a) => a.staffRole !== null;
export const isSuper: Allow = (a) => a.staffRole === "SUPER_ADMIN";
export const isHod: Allow = (a) => a.staffRole === "HOD";
/** Keeps users, courses and batches. */
export const managesData: Allow = (a) => a.staffRole === "SUPER_ADMIN" || a.staffRole === "DEPARTMENT_ADMIN";
/** Chooses mentors, approves leave and watches results. */
export const decides: Allow = (a) => a.staffRole === "SUPER_ADMIN" || a.staffRole === "HOD";
export const runsDepartment: Allow = (a) => managesData(a) || decides(a);
/** Teaching staff, HODs included. */
export const isFaculty: Allow = (a) => a.staffRole === "TEACHER" || a.staffRole === "HOD";
const teaches: Allow = (a) => a.teaches;
const looksAfter: Allow = (a) => a.isMentor || a.isCoordinator;

export interface MenuItem { label: string; path: string; icon: typeof Home; for: Allow; short?: string }

const MENU: { title: string; items: MenuItem[] }[] = [
  {
    title: "",
    items: [
      { label: "Dashboard", path: "/student", icon: Home, for: isStudent, short: "Home" },
      { label: "Subjects", path: "/student/subjects", icon: BookOpen, for: isStudent },
      { label: "Teachers", path: "/student/faculty", icon: Users, for: isStudent },
      { label: "Messages", path: "/student/messages", icon: MessageSquare, for: isStudent },
      { label: "Test reports", path: "/student/documents", icon: FileBarChart, for: isStudent, short: "Tests" },
      { label: "Dashboard", path: "/admin", icon: LayoutDashboard, for: runsDepartment },
      { label: "Dashboard", path: "/faculty", icon: LayoutDashboard, for: (a) => a.staffRole === "TEACHER" },
    ],
  },
  {
    title: "Department",
    items: [
      { label: "Leave approvals", path: "/admin/approvals", icon: CalendarCheck, for: isHod },
      { label: "Mentors", path: "/admin/mentors", icon: UserCheck, for: isHod },
      { label: "Lecture corrections", path: "/admin/lectures", icon: CalendarDays, for: isHod },
      { label: "Reports", path: "/admin/reports", icon: FileText, for: isHod },
    ],
  },
  {
    title: "People",
    items: [
      { label: "Users", path: "/admin/users", icon: Users, for: managesData },
      { label: "Mentors", path: "/admin/mentors", icon: UserCheck, for: isSuper },
      { label: "Leave approvals", path: "/admin/approvals", icon: CalendarCheck, for: isSuper },
    ],
  },
  {
    title: "Structure",
    items: [
      { label: "Departments", path: "/admin/departments", icon: Building2, for: isSuper },
      { label: "Courses", path: "/admin/courses", icon: BookOpen, for: managesData },
      { label: "Batches", path: "/admin/batches", icon: Layers, for: managesData },
    ],
  },
  {
    title: "College",
    items: [
      { label: "Reports", path: "/admin/reports", icon: FileText, for: isSuper },
      { label: "History", path: "/admin/audit-log", icon: History, for: isSuper },
      { label: "Settings", path: "/admin/settings", icon: SlidersHorizontal, for: isSuper },
    ],
  },
  {
    title: "Teaching",
    items: [
      { label: "Attendance", path: "/faculty/attendance", icon: CalendarDays, for: teaches },
      { label: "CIE marks", path: "/faculty/cie-marks", icon: ClipboardList, for: teaches },
      { label: "Students", path: "/faculty/students", icon: Users, for: teaches },
    ],
  },
  {
    title: "Students in my care",
    items: [
      { label: "My division", path: "/faculty/cc", icon: Shield, for: (a) => a.isCoordinator },
      { label: "Leave requests", path: "/faculty/leave", icon: CalendarCheck, for: looksAfter },
    ],
  },
  {
    title: "Me",
    items: [
      { label: "Messages", path: "/faculty/messages", icon: MessageSquare, for: isFaculty },
      { label: "Reports", path: "/faculty/reports", icon: FileText, for: (a) => a.staffRole === "TEACHER" && (a.teaches || a.isMentor) },
      { label: "My account", path: "/account", icon: Settings, for: isStaff },
    ],
  },
];

/** Only the pages this person can use. */
export const menuFor = (access: Access) =>
  MENU.map((g) => ({ ...g, items: g.items.filter((i) => i.for(access)) })).filter((g) => g.items.length > 0);

const NOBODY: Access = { staffRole: null, isMentor: false, isCoordinator: false, teaches: false };
export const accessOf = (user: AuthUser | null): Access => user?.access ?? NOBODY;

export const homeFor = (access: Access) => (isStudent(access) ? "/student" : runsDepartment(access) ? "/admin" : "/faculty");

/** The person's duties in words, for the menu and the user list. */
export function roleName(access: Pick<Access, "staffRole"> & Partial<Access>) {
  if (access.staffRole === "SUPER_ADMIN") return "Super admin";
  if (access.staffRole === "DEPARTMENT_ADMIN") return "Department admin";
  if (access.staffRole === "HOD") return "HOD";
  if (access.staffRole === null) return "Student";
  const duties = [access.isCoordinator && "Class coordinator", access.isMentor && "Mentor", access.teaches && "Teacher"].filter(Boolean);
  return duties.join(", ") || "Teacher";
}

import { lazy, type ComponentType } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { AppLayout } from "./components/app-layout";
import { ProtectedRoute } from "./components/protected-route";
import {
  decides, isFaculty, isHod, isStaff, isStudent, isSuper, managesData, runsDepartment, type Allow,
} from "./lib/access";
import { LandingPage } from "./pages/landing-page";
import { LoginPage } from "./pages/login-page";
import { NotFoundPage } from "./pages/not-found";

/** A page and who may open it. It is downloaded only when it is opened. */
function page<K extends string>(path: string, allow: Allow, load: () => Promise<Record<K, ComponentType>>, name: K) {
  const Screen = lazy(() => load().then((module) => ({ default: module[name] })));
  return { path, element: <ProtectedRoute allow={allow}><Screen /></ProtectedRoute> };
}

const anyone: Allow = () => true;

// Addresses that were used before, still found in older notifications and bookmarks
const MOVED: Record<string, string> = {
  "/faculty/courses": "/faculty",
  "/faculty/alerts": "/faculty/students?show=attention",
  "/faculty/settings": "/account",
  "/admin/assignments": "/admin/mentors",
  "/admin/leadership": "/admin",
};

export const router = createBrowserRouter([
  { path: "/", element: <LandingPage /> },
  { path: "/login", element: <LoginPage /> },
  {
    element: <ProtectedRoute allow={anyone}><AppLayout /></ProtectedRoute>,
    children: [
      page("/account", anyone, () => import("./pages/account"), "AccountPage"),

      page("/student", isStudent, () => import("./pages/student-dashboard"), "StudentDashboard"),
      page("/student/subjects", isStudent, () => import("./pages/student-subjects"), "StudentSubjects"),
      page("/student/faculty", isStudent, () => import("./pages/student-faculty"), "StudentFaculty"),
      page("/student/messages", isStudent, () => import("./pages/messages"), "MessagesPage"),
      page("/student/documents", isStudent, () => import("./pages/student-documents"), "StudentDocuments"),

      page("/faculty", isFaculty, () => import("./pages/faculty-dashboard"), "FacultyDashboard"),
      page("/faculty/students", isFaculty, () => import("./pages/faculty-students"), "FacultyStudents"),
      page("/faculty/student/:id", isStaff, () => import("./pages/faculty-student-profile"), "FacultyStudentProfile"),
      page("/faculty/attendance", isFaculty, () => import("./pages/faculty-attendance"), "FacultyAttendance"),
      page("/faculty/cie-marks", isFaculty, () => import("./pages/faculty-cie-marks"), "FacultyCieMarks"),
      page("/faculty/cc", isFaculty, () => import("./pages/faculty-cc"), "FacultyClassCoordinator"),
      page("/faculty/leave", isFaculty, () => import("./pages/faculty-leave"), "FacultyLeave"),
      page("/faculty/messages", isFaculty, () => import("./pages/messages"), "MessagesPage"),
      page("/faculty/reports", isFaculty, () => import("./pages/faculty-reports"), "FacultyReports"),

      page("/admin", runsDepartment, () => import("./pages/admin-dashboard"), "AdminDashboard"),
      page("/admin/students", runsDepartment, () => import("./pages/admin-students"), "AdminStudents"),
      page("/admin/mentors", decides, () => import("./pages/admin-mentors"), "AdminMentors"),
      page("/admin/approvals", decides, () => import("./pages/admin-approvals"), "AdminApprovals"),
      page("/admin/reports", decides, () => import("./pages/admin-reports"), "AdminReports"),
      page("/admin/lectures", isHod, () => import("./pages/admin-lectures"), "AdminLectures"),
      page("/admin/users", managesData, () => import("./pages/admin-users"), "AdminUsers"),
      page("/admin/courses", managesData, () => import("./pages/admin-courses"), "AdminCourses"),
      page("/admin/batches", managesData, () => import("./pages/admin-batches"), "AdminBatches"),
      page("/admin/departments", isSuper, () => import("./pages/admin-departments"), "AdminDepartments"),
      page("/admin/audit-log", isSuper, () => import("./pages/admin-audit-log"), "AdminAuditLog"),
      page("/admin/settings", isSuper, () => import("./pages/admin-settings"), "AdminSettings"),
    ],
  },
  ...Object.entries(MOVED).map(([path, to]) => ({ path, element: <Navigate to={to} replace /> })),
  { path: "*", element: <NotFoundPage /> },
]);

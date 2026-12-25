import { lazy, Suspense, type ComponentType } from "react";
import { createBrowserRouter } from "react-router";
import { Loader2 } from "lucide-react";
import { ProtectedRoute } from "./components/protected-route";

import { LandingPage } from "./pages/landing-page";
import { LoginPage } from "./pages/login-page";
import { NotFoundPage } from "./pages/not-found";

/** Downloads a screen only when it is opened, so the first page appears sooner. */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const FacultyDashboard = page(() => import("./pages/faculty-dashboard"), "FacultyDashboard");
const FacultyStudents = page(() => import("./pages/faculty-students"), "FacultyStudents");
const FacultyStudentProfile = page(() => import("./pages/faculty-student-profile"), "FacultyStudentProfile");
const FacultyAttendance = page(() => import("./pages/faculty-attendance"), "FacultyAttendance");
const FacultyCieMarks = page(() => import("./pages/faculty-cie-marks"), "FacultyCieMarks");
const FacultyCourses = page(() => import("./pages/faculty-courses"), "FacultyCourses");
const FacultyAlerts = page(() => import("./pages/faculty-alerts"), "FacultyAlerts");
const FacultyReports = page(() => import("./pages/faculty-reports"), "FacultyReports");
const FacultySettings = page(() => import("./pages/faculty-settings"), "FacultySettings");
const FacultyClassCoordinator = page(() => import("./pages/faculty-cc"), "FacultyClassCoordinator");
const FacultyMessages = page(() => import("./pages/faculty-messages"), "FacultyMessages");

const StudentDashboard = page(() => import("./pages/student-dashboard"), "StudentDashboard");
const StudentMessages = page(() => import("./pages/student-messages"), "StudentMessages");
const StudentSubjects = page(() => import("./pages/student-subjects"), "StudentSubjects");
const StudentFaculty = page(() => import("./pages/student-faculty"), "StudentFaculty");
const StudentDocuments = page(() => import("./pages/student-documents"), "StudentDocuments");

const AdminDashboard = page(() => import("./pages/admin-dashboard"), "AdminDashboard");
const AdminAuditLog = page(() => import("./pages/admin-audit-log"), "AdminAuditLog");
const AdminDepartments = page(() => import("./pages/admin-departments"), "AdminDepartments");
const AdminUsers = page(() => import("./pages/admin-users"), "AdminUsers");
const AdminCourses = page(() => import("./pages/admin-courses"), "AdminCourses");
const AdminAssignments = page(() => import("./pages/admin-assignments"), "AdminAssignments");
const AdminBatches = page(() => import("./pages/admin-batches"), "AdminBatches");
const AdminApprovals = page(() => import("./pages/admin-approvals"), "AdminApprovals");
const LeadershipDashboard = page(() => import("./pages/leadership-dashboard"), "LeadershipDashboard");
const AdminReports = page(() => import("./pages/admin-reports"), "AdminReports");
const AdminSettings = page(() => import("./pages/admin-settings"), "AdminSettings");

const guard = (roles: ("student" | "faculty" | "admin")[], element: React.ReactNode) => (
  <ProtectedRoute allowedRoles={roles}>
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
        </div>
      }
    >
      {element}
    </Suspense>
  </ProtectedRoute>
);

export const router = createBrowserRouter([
  { path: "/", element: <LandingPage /> },
  { path: "/login", element: <LoginPage /> },

  // Faculty (protected)
  { path: "/faculty", element: guard(["faculty", "admin"], <FacultyDashboard />) },
  { path: "/faculty/students", element: guard(["faculty", "admin"], <FacultyStudents />) },
  { path: "/faculty/student/:id", element: guard(["faculty", "admin"], <FacultyStudentProfile />) },
  { path: "/faculty/attendance", element: guard(["faculty", "admin"], <FacultyAttendance />) },
  { path: "/faculty/cie-marks", element: guard(["faculty", "admin"], <FacultyCieMarks />) },
  { path: "/faculty/courses", element: guard(["faculty", "admin"], <FacultyCourses />) },
  { path: "/faculty/messages", element: guard(["faculty", "admin"], <FacultyMessages />) },
  { path: "/faculty/alerts", element: guard(["faculty", "admin"], <FacultyAlerts />) },
  { path: "/faculty/reports", element: guard(["faculty", "admin"], <FacultyReports />) },
  { path: "/faculty/settings", element: guard(["faculty", "admin"], <FacultySettings />) },
  { path: "/faculty/cc", element: guard(["faculty", "admin"], <FacultyClassCoordinator />) },

  // Student (protected)
  { path: "/student", element: guard(["student"], <StudentDashboard />) },
  { path: "/student/subjects", element: guard(["student"], <StudentSubjects />) },
  { path: "/student/faculty", element: guard(["student"], <StudentFaculty />) },
  { path: "/student/messages", element: guard(["student"], <StudentMessages />) },
  { path: "/student/documents", element: guard(["student"], <StudentDocuments />) },

  // Admin (protected)
  { path: "/admin", element: guard(["admin"], <AdminDashboard />) },
  { path: "/admin/leadership", element: guard(["admin"], <LeadershipDashboard />) },
  { path: "/admin/audit-log", element: guard(["admin"], <AdminAuditLog />) },
  { path: "/admin/departments", element: guard(["admin"], <AdminDepartments />) },
  { path: "/admin/users", element: guard(["admin"], <AdminUsers />) },
  { path: "/admin/courses", element: guard(["admin"], <AdminCourses />) },
  { path: "/admin/assignments", element: guard(["admin"], <AdminAssignments />) },
  { path: "/admin/batches", element: guard(["admin"], <AdminBatches />) },
  { path: "/admin/approvals", element: guard(["admin"], <AdminApprovals />) },
  { path: "/admin/reports", element: guard(["admin"], <AdminReports />) },
  { path: "/admin/settings", element: guard(["admin"], <AdminSettings />) },

  // 404 catch-all
  { path: "*", element: <NotFoundPage /> },
]);

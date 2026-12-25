import { Router } from "express";
import {
  dashboard,
  studentsHandler,
  departments,
  createDepartmentHandler,
  updateDepartmentHandler,
  deleteDepartmentHandler,
  users,
  courses,
  createCourseHandler,
  updateCourseHandler,
  deleteCourseHandler,
  createUserHandler,
  updateUserHandler,
  deleteUserHandler,
  userStatusHandler,
  leadership,
  auditLog,
  exportAuditLogHandler,
  cleanAuditLogHandler,
  thresholds,
  getThresholdsHandler,
  getReportsHandler,
  generateReportHandler,
  downloadReportHandler,
  assignMentorHandler,
  assignCCHandler,
  exportUsersHandler,
  exportCoursesHandler,
  runBatchMLHandler,
  getDivisionsHandler,
  updateDivisionsHandler,
  getBatchesHandler,
  autoCreateBatchesHandler,
  assignBatchMentorHandler,
  assignStudentToBatchHandler,
  shareMentorsHandler,
  departmentStatusHandler,
  setHodHandler,
} from "../controllers/admin.controller";
import { authenticate } from "../middleware/auth";
import { staffGuard } from "../middleware/role-guard";
import { asyncHandler } from "../middleware/error-handler";

const router = Router();

// The super admin looks after the college, a department admin the data of one department, and an
// HOD the people of one department. The services limit the last two to their own department.
const superAdmin = staffGuard("SUPER_ADMIN");
const dataAdmins = staffGuard("SUPER_ADMIN", "DEPARTMENT_ADMIN");
const deciders = staffGuard("SUPER_ADMIN", "HOD");

router.use(authenticate, staffGuard("SUPER_ADMIN", "DEPARTMENT_ADMIN", "HOD"));

// Everyone here may look
router.get("/dashboard", asyncHandler(dashboard));
router.get("/students", asyncHandler(studentsHandler));
router.get("/departments", asyncHandler(departments));
router.get("/users", asyncHandler(users));
router.get("/courses", asyncHandler(courses));
router.get("/thresholds", asyncHandler(getThresholdsHandler));
router.get("/divisions/:dept", asyncHandler(getDivisionsHandler));
router.get("/batches/:dept", asyncHandler(getBatchesHandler));

// Departments, their HODs, the warning limits and the history
router.post("/departments", superAdmin, asyncHandler(createDepartmentHandler));
router.put("/departments/:id", superAdmin, asyncHandler(updateDepartmentHandler));
router.put("/departments/:id/status", superAdmin, asyncHandler(departmentStatusHandler));
router.put("/departments/:id/hod", superAdmin, asyncHandler(setHodHandler));
router.delete("/departments/:id", superAdmin, asyncHandler(deleteDepartmentHandler));
router.put("/thresholds", superAdmin, asyncHandler(thresholds));
router.get("/audit-log", superAdmin, asyncHandler(auditLog));
router.get("/audit-log/export", superAdmin, asyncHandler(exportAuditLogHandler));
router.post("/audit-log/cleanup", superAdmin, asyncHandler(cleanAuditLogHandler));
router.post("/ml/run-batch", superAdmin, asyncHandler(runBatchMLHandler));

// Users, courses, divisions and batches
router.post("/users", dataAdmins, asyncHandler(createUserHandler));
router.put("/users/:id", dataAdmins, asyncHandler(updateUserHandler));
router.put("/users/:id/status", dataAdmins, asyncHandler(userStatusHandler));
router.delete("/users/:id", superAdmin, asyncHandler(deleteUserHandler));
router.get("/export/users", dataAdmins, asyncHandler(exportUsersHandler));
router.post("/courses", dataAdmins, asyncHandler(createCourseHandler));
router.put("/courses/:id", dataAdmins, asyncHandler(updateCourseHandler));
router.delete("/courses/:id", dataAdmins, asyncHandler(deleteCourseHandler));
router.get("/export/courses", dataAdmins, asyncHandler(exportCoursesHandler));
router.put("/departments/:id/divisions", dataAdmins, asyncHandler(updateDivisionsHandler));
router.post("/batches/auto-create", dataAdmins, asyncHandler(autoCreateBatchesHandler));
router.put("/batches/assign-student", dataAdmins, asyncHandler(assignStudentToBatchHandler));

// Mentors, coordinators and results
router.put("/assignments/mentor", deciders, asyncHandler(assignMentorHandler));
router.put("/assignments/cc", deciders, asyncHandler(assignCCHandler));
router.put("/batches/assign-mentor", deciders, asyncHandler(assignBatchMentorHandler));
router.post("/batches/share-mentors", deciders, asyncHandler(shareMentorsHandler));
router.get("/leadership", deciders, asyncHandler(leadership));
router.get("/reports", deciders, asyncHandler(getReportsHandler));
router.post("/reports/generate", deciders, asyncHandler(generateReportHandler));
router.get("/reports/:id/download", deciders, asyncHandler(downloadReportHandler));

export default router;

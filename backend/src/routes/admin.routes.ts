import { Router } from "express";
import {
  dashboard,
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
} from "../controllers/admin.controller";
import { authenticate } from "../middleware/auth";
import { roleGuard } from "../middleware/role-guard";
import { asyncHandler } from "../middleware/error-handler";

const router = Router();

router.use(authenticate, roleGuard("ADMIN", "SUPER_ADMIN"));

// Read operations
router.get("/dashboard", asyncHandler(dashboard));
router.get("/departments", asyncHandler(departments));
router.get("/users", asyncHandler(users));
router.get("/courses", asyncHandler(courses));
router.get("/leadership", asyncHandler(leadership));
router.get("/audit-log", asyncHandler(auditLog));
router.get("/audit-log/export", asyncHandler(exportAuditLogHandler));
router.post("/audit-log/cleanup", asyncHandler(cleanAuditLogHandler));
router.get("/thresholds", asyncHandler(getThresholdsHandler));

// Export operations
router.get("/export/users", asyncHandler(exportUsersHandler));
router.get("/export/courses", asyncHandler(exportCoursesHandler));

// User write operations
router.post("/users", asyncHandler(createUserHandler));
router.put("/users/:id", asyncHandler(updateUserHandler));
router.put("/users/:id/status", asyncHandler(userStatusHandler));
router.delete("/users/:id", asyncHandler(deleteUserHandler));

// Course write operations
router.post("/courses", asyncHandler(createCourseHandler));
router.put("/courses/:id", asyncHandler(updateCourseHandler));
router.delete("/courses/:id", asyncHandler(deleteCourseHandler));

// Department write operations
router.post("/departments", asyncHandler(createDepartmentHandler));
router.put("/departments/:id", asyncHandler(updateDepartmentHandler));
router.delete("/departments/:id", asyncHandler(deleteDepartmentHandler));

// Threshold operations
router.put("/thresholds", asyncHandler(thresholds));

// Assignment operations
router.put("/assignments/mentor", asyncHandler(assignMentorHandler));
router.put("/assignments/cc", asyncHandler(assignCCHandler));

// Reports
router.get("/reports", asyncHandler(getReportsHandler));
router.post("/reports/generate", asyncHandler(generateReportHandler));
router.get("/reports/:id/download", asyncHandler(downloadReportHandler));

// ML Batch Prediction
router.post("/ml/run-batch", asyncHandler(runBatchMLHandler));

// Division & Batch Management
router.get("/divisions/:dept", asyncHandler(getDivisionsHandler));
router.put("/departments/:id/divisions", asyncHandler(updateDivisionsHandler));
router.get("/batches/:dept", asyncHandler(getBatchesHandler));
router.post("/batches/auto-create", asyncHandler(autoCreateBatchesHandler));
router.put("/batches/assign-mentor", asyncHandler(assignBatchMentorHandler));
router.put("/batches/assign-student", asyncHandler(assignStudentToBatchHandler));

export default router;

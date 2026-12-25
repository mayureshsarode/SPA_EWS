import { Router } from "express";
import {
  dashboard,
  studentProfile,
  alertsHandler,
  updateProfile,
  studentFollowUps,
  createFollowUp,
  reviewFollowUpHandler,
  myFollowUps,
  exportAttendance,
  exportMarks,
  exportDefaulters,
  runStudentMLHandler,
  studentTrends,
  studentReport,
  studentList,
} from "../controllers/faculty.controller";
import { authenticate } from "../middleware/auth";
import { roleGuard } from "../middleware/role-guard";
import { asyncHandler } from "../middleware/error-handler";
import { requireFullAccess, requireStudentAccess } from "../services/access.service";

const router = Router();

router.use(authenticate, roleGuard("FACULTY", "ADMIN", "SUPER_ADMIN"));

// Dashboard
router.get("/me/dashboard", asyncHandler(dashboard));

// Profile
router.put("/me/profile", asyncHandler(updateProfile));

// Alerts
router.get("/me/alerts", asyncHandler(alertsHandler));

// Student data: every /students/:id route is limited to the staff responsible for that student
router.use("/students/:id", asyncHandler(requireStudentAccess));
router.get("/students/:id", asyncHandler(studentProfile));

// The rest is only for the mentor and the HOD
const full = asyncHandler(requireFullAccess);
router.get("/students/:id/trends", full, asyncHandler(studentTrends));
router.get("/students/:id/report", full, asyncHandler(studentReport));

// Mentor follow-up: what was done for a student, and whether it helped
router.get("/students/:id/follow-ups", full, asyncHandler(studentFollowUps));
router.post("/students/:id/follow-ups", full, roleGuard("FACULTY"), asyncHandler(createFollowUp));
router.get("/me/follow-ups", asyncHandler(myFollowUps));
router.put("/follow-ups/:followUpId/review", asyncHandler(reviewFollowUpHandler));

// ML Trigger
router.post("/students/:id/ml", full, asyncHandler(runStudentMLHandler));

// CSV exports
router.get("/export/attendance", asyncHandler(exportAttendance));
router.get("/export/marks", asyncHandler(exportMarks));
router.get("/export/defaulters", asyncHandler(exportDefaulters));

router.get("/export/students", asyncHandler(studentList)); // PDF

// CC Stats
const { ccStatsHandler } = require("../controllers/faculty.controller");
router.get("/me/cc-stats", asyncHandler(ccStatsHandler));

export default router;

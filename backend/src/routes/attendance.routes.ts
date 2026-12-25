import { Router } from "express";
import { departmentClasses, editLecture, getStudents, history, lecture, submitAttendance } from "../controllers/attendance.controller";
import { authenticate } from "../middleware/auth";
import { roleGuard } from "../middleware/role-guard";
import { asyncHandler } from "../middleware/error-handler";

const router = Router();

// Only faculty should mark attendance
router.use(authenticate, roleGuard("FACULTY"));

router.get("/department", asyncHandler(departmentClasses));
router.get("/:offeringId/students", asyncHandler(getStudents));
router.get("/:offeringId/history", asyncHandler(history));
router.get("/:offeringId/lectures/:lectureId", asyncHandler(lecture));
router.put("/:offeringId/lectures/:lectureId", asyncHandler(editLecture));
router.post("/:offeringId/mark", asyncHandler(submitAttendance));

export default router;

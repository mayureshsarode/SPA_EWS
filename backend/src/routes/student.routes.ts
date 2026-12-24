import { Router } from "express";
import { dashboard, faculty } from "../controllers/student.controller";
import { authenticate } from "../middleware/auth";
import { roleGuard } from "../middleware/role-guard";
import { asyncHandler } from "../middleware/error-handler";
import { httpError } from "../lib/http-error";
import multer from "multer";

// Configure multer for in-memory PDF upload (max 10MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(httpError(400, "Only PDF files are allowed"));
    }
  },
});

const router = Router();

router.use(authenticate, roleGuard("STUDENT"));

router.get("/me/dashboard", asyncHandler(dashboard));
router.get("/me/faculty", asyncHandler(faculty));

const { assessmentsHandler, uploadAssessmentHandler } = require("../controllers/student.controller");
router.get("/me/assessments", asyncHandler(assessmentsHandler));
router.post("/me/assessments/upload", upload.single("file"), asyncHandler(uploadAssessmentHandler));

export default router;

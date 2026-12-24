import { Router } from "express";
import {
  login,
  me,
  logout,
  changePassword,
  requestOtpHandler,
  verifyOtpHandler,
  forgotPassword,
} from "../controllers/auth.controller";
import { authenticate } from "../middleware/auth";
import { asyncHandler } from "../middleware/error-handler";

const router = Router();

router.post("/login", asyncHandler(login));
router.get("/me", authenticate, asyncHandler(me));
router.post("/logout", asyncHandler(logout));
router.put("/change-password", authenticate, asyncHandler(changePassword));
router.post("/request-otp", asyncHandler(requestOtpHandler));
router.post("/verify-otp", asyncHandler(verifyOtpHandler));
router.post("/forgot-password", asyncHandler(forgotPassword));

export default router;

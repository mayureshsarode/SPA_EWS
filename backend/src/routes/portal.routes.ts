import { Router } from "express";
import { notificationsHandler, readNotificationsHandler, searchHandler } from "../controllers/portal.controller";
import { authenticate } from "../middleware/auth";
import { asyncHandler } from "../middleware/error-handler";

// Used by the top bar of every portal, whatever the role
const router = Router();

router.get("/notifications", authenticate, asyncHandler(notificationsHandler));
router.put("/notifications/read", authenticate, asyncHandler(readNotificationsHandler));
router.put("/notifications/:id/read", authenticate, asyncHandler(readNotificationsHandler));
router.get("/search", authenticate, asyncHandler(searchHandler));

export default router;

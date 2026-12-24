import { Router } from "express";
import { contacts, conversations, messages, send, read, unread } from "../controllers/chat.controller";
import { authenticate } from "../middleware/auth";
import { asyncHandler } from "../middleware/error-handler";
import { assertChatAvailable } from "../services/chat.service";

const router = Router();

// All chat routes require authentication (any role)
router.use(authenticate);
router.use((_req, _res, next) => {
  assertChatAvailable();
  next();
});

router.get("/contacts", asyncHandler(contacts));
router.get("/conversations", asyncHandler(conversations));
router.get("/unread", asyncHandler(unread));
router.get("/messages/:otherUserId", asyncHandler(messages));
router.post("/send", asyncHandler(send));
router.put("/read/:otherUserId", asyncHandler(read));

export default router;

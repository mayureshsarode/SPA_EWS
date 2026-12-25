import { Request, Response } from "express";
import { getNotifications, markNotificationsRead } from "../services/notification.service";
import { search } from "../services/search.service";

export async function notificationsHandler(req: Request, res: Response) {
  const data = await getNotifications(req.user!.userId);
  res.json({ success: true, data });
}

export async function readNotificationsHandler(req: Request, res: Response) {
  const data = await markNotificationsRead(req.user!.userId, req.params.id as string | undefined);
  res.json({ success: true, ...data });
}

export async function searchHandler(req: Request, res: Response) {
  const data = await search(req.user!.userId, req.user!.staffRole, req.query.q);
  res.json({ success: true, data });
}

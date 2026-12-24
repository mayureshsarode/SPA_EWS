import { Request, Response } from "express";
import { getLectureHistory, getStudentsForAttendance, markAttendance } from "../services/attendance.service";

export async function getStudents(req: Request, res: Response) {
  const offeringId = req.params.offeringId as string;
  const data = await getStudentsForAttendance(offeringId, req.user!.userId, req.query.date as string | undefined);
  res.json({ success: true, data });
}

export async function submitAttendance(req: Request, res: Response) {
  const offeringId = req.params.offeringId as string;
  const { entries, date, anotherLecture } = req.body;
  const result = await markAttendance(offeringId, entries, req.user!.userId, { date, anotherLecture: anotherLecture === true });
  res.json({ success: true, ...result });
}

export async function history(req: Request, res: Response) {
  const data = await getLectureHistory(req.params.offeringId as string, req.user!.userId);
  res.json({ success: true, data });
}

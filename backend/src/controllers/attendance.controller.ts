import { Request, Response } from "express";
import {
  correctLecture,
  getDepartmentClasses,
  getLecture,
  getLectureHistory,
  getStudentsForAttendance,
  markAttendance,
} from "../services/attendance.service";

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

export async function departmentClasses(req: Request, res: Response) {
  res.json({ success: true, data: await getDepartmentClasses(req.user!.userId) });
}

export async function lecture(req: Request, res: Response) {
  const { offeringId, lectureId } = req.params as Record<string, string>;
  res.json({ success: true, data: await getLecture(offeringId, lectureId, req.user!.userId) });
}

export async function editLecture(req: Request, res: Response) {
  const { offeringId, lectureId } = req.params as Record<string, string>;
  const result = await correctLecture(offeringId, lectureId, req.body.entries, req.user!.userId);
  res.json({ success: true, ...result });
}

export async function history(req: Request, res: Response) {
  const data = await getLectureHistory(req.params.offeringId as string, req.user!.userId);
  res.json({ success: true, data });
}

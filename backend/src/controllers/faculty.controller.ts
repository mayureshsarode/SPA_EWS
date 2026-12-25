import { Request, Response } from "express";
import { getFacultyDashboard, getStudentProfileForFaculty } from "../services/faculty.service";
import { updateFacultyProfile } from "../services/faculty.service";
import {
  exportDefaultersCSV,
  exportFacultyAttendanceCSV,
  exportFacultyMarksCSV,
  getFacultyAlerts,
} from "../services/faculty-export.service";
import { addFollowUp, getFollowUps, getMyFollowUps, reviewFollowUp } from "../services/follow-up.service";
import { getStudentTrends, studentListPdf, studentReportPdf } from "../services/student-report.service";
import { sendPdf } from "../lib/pdf";
import { hasFullAccess } from "../services/access.service";

export async function dashboard(req: Request, res: Response) {
  const data = await getFacultyDashboard(req.user!.userId);
  res.json({ success: true, data });
}

export async function studentProfile(req: Request, res: Response) {
  const id = req.params.id as string;
  const data = await getStudentProfileForFaculty(id, await hasFullAccess(req.user!.userId, id));
  res.json({ success: true, data });
}

export async function ccStatsHandler(req: Request, res: Response) {
  const { getClassCoordinatorStats } = require("../services/faculty.service");
  const data = await getClassCoordinatorStats(req.user!.userId);
  res.json({ success: true, data });
}

export async function alertsHandler(req: Request, res: Response) {
  const data = await getFacultyAlerts(req.user!.userId);
  res.json({ success: true, data });
}

export async function updateProfile(req: Request, res: Response) {
  const data = await updateFacultyProfile(req.user!.userId, req.body);
  res.json({ success: true, ...data });
}

export async function studentFollowUps(req: Request, res: Response) {
  const data = await getFollowUps(req.params.id as string);
  res.json({ success: true, data });
}

export async function createFollowUp(req: Request, res: Response) {
  const data = await addFollowUp(req.params.id as string, req.user!.userId, req.body);
  res.status(201).json({ success: true, data });
}

export async function reviewFollowUpHandler(req: Request, res: Response) {
  const data = await reviewFollowUp(req.params.followUpId as string, req.user!.userId, req.body);
  res.json({ success: true, ...data });
}

export async function myFollowUps(req: Request, res: Response) {
  const data = await getMyFollowUps(req.user!.userId);
  res.json({ success: true, data });
}

export async function exportAttendance(req: Request, res: Response) {
  const csv = await exportFacultyAttendanceCSV(req.user!.userId);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=attendance.csv");
  res.send(csv);
}

export async function exportMarks(req: Request, res: Response) {
  const csv = await exportFacultyMarksCSV(req.user!.userId);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=marks.csv");
  res.send(csv);
}

export async function exportDefaulters(req: Request, res: Response) {
  const csv = await exportDefaultersCSV(req.user!.userId);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=defaulters.csv");
  res.send(csv);
}

export async function runStudentMLHandler(req: Request, res: Response) {
  const { runSingleStudentPrediction } = require("../services/ml.service");
  const result = await runSingleStudentPrediction(req.params.id as string);
  res.json({ success: true, ...result });
}

export async function studentTrends(req: Request, res: Response) {
  res.json({ success: true, data: await getStudentTrends(req.params.id as string, req.user!.userId) });
}

export async function studentReport(req: Request, res: Response) {
  const { file, name } = await studentReportPdf(req.params.id as string);
  sendPdf(res, file, name);
}

export async function studentList(req: Request, res: Response) {
  sendPdf(res, await studentListPdf(req.query.list, req.user!.userId), "students.pdf");
}

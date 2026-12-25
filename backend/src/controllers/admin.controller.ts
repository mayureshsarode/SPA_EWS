import { Request, Response } from "express";
import { httpError } from "../lib/http-error";
import { getDepartmentStudents, getAdminDashboard, getLeadershipData } from "../services/admin-dashboard.service";
import { assignClassCoordinator, assignMentor } from "../services/assignment.service";
import { cleanAuditLog, exportOldAuditLog, getAuditLog } from "../services/audit.service";
import { assignBatchMentor, assignStudentToBatch, autoCreateBatches, getBatches, shareMentors } from "../services/batch.service";
import { getThresholds, saveThresholds } from "../services/config.service";
import { createCourse, deleteCourse, exportCoursesCSV, getCourses, updateCourse } from "../services/course.service";
import {
  createDepartment,
  deleteDepartment,
  getDepartments,
  getDivisions,
  setDepartmentActive,
  setHod,
  updateDepartment,
  updateDivisions,
} from "../services/department.service";
import { createUser, deleteUser, exportUsersCSV, getUsers, setUserActive, updateUser } from "../services/user.service";
import { sendPdf } from "../lib/pdf";
import { generateReport, getReportFile, getReportPdf, getReports } from "../services/report.service";

export async function dashboard(req: Request, res: Response) {
  const data = await getAdminDashboard(req.user!.userId);
  res.json({ success: true, data });
}

export async function studentsHandler(req: Request, res: Response) {
  res.json({ success: true, data: await getDepartmentStudents(req.user!.userId) });
}

export async function departments(req: Request, res: Response) {
  const data = await getDepartments(req.user!.userId, req.query.hidden === "true");
  res.json({ success: true, data });
}

export async function createDepartmentHandler(req: Request, res: Response) {
  const data = await createDepartment(req.body, req.user!.userId);
  res.status(201).json({ success: true, data });
}

export async function updateDepartmentHandler(req: Request, res: Response) {
  const data = await updateDepartment(req.params.id as string, req.body, req.user!.userId);
  res.json({ success: true, data });
}

export async function departmentStatusHandler(req: Request, res: Response) {
  res.json({ success: true, ...(await setDepartmentActive(req.params.id as string, req.body.active, req.user!.userId)) });
}

export async function setHodHandler(req: Request, res: Response) {
  res.json({ success: true, ...(await setHod(req.params.id as string, req.body.facultyUserId, req.user!.userId)) });
}

export async function deleteDepartmentHandler(req: Request, res: Response) {
  const data = await deleteDepartment(req.params.id as string, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function users(req: Request, res: Response) {
  const { search, role } = req.query;
  const page = req.query.page === undefined ? undefined : Number(req.query.page);
  if (page !== undefined && !(Number.isInteger(page) && page >= 1 && page <= 100000)) throw httpError(400, "page must be a whole number from 1");
  const { users, ...count } = await getUsers(search as string, role as string, req.user!.userId, page);
  res.json({ success: true, data: users, ...count });
}

export async function courses(req: Request, res: Response) {
  const data = await getCourses(req.user!.userId);
  res.json({ success: true, data });
}

export async function createCourseHandler(req: Request, res: Response) {
  const data = await createCourse(req.body, req.user!.userId);
  res.status(201).json({ success: true, data });
}

export async function updateCourseHandler(req: Request, res: Response) {
  const data = await updateCourse(req.params.id as string, req.body, req.user!.userId);
  res.json({ success: true, data });
}

export async function deleteCourseHandler(req: Request, res: Response) {
  const data = await deleteCourse(req.params.id as string, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function createUserHandler(req: Request, res: Response) {
  const data = await createUser(req.body, req.user!.userId);
  res.status(201).json({ success: true, data });
}

export async function updateUserHandler(req: Request, res: Response) {
  const data = await updateUser(req.params.id as string, req.body, req.user!.userId);
  res.json({ success: true, data });
}

export async function deleteUserHandler(req: Request, res: Response) {
  const data = await deleteUser(req.params.id as string, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function leadership(req: Request, res: Response) {
  const data = await getLeadershipData(req.user!.userId);
  res.json({ success: true, data });
}

export async function auditLog(req: Request, res: Response) {
  const { search, action, limit, offset } = req.query;
  const data = await getAuditLog({
    search: search as string,
    action: action as string,
    limit: limit ? parseInt(limit as string) : undefined,
    offset: offset ? parseInt(offset as string) : undefined,
  }, req.user!.userId);
  res.json({ success: true, data });
}

export async function userStatusHandler(req: Request, res: Response) {
  res.json({ success: true, ...(await setUserActive(req.params.id as string, req.body.active, req.user!.userId)) });
}

export async function exportAuditLogHandler(req: Request, res: Response) {
  res.json({ success: true, data: await exportOldAuditLog(req.query.before, req.user!.userId) });
}

export async function cleanAuditLogHandler(req: Request, res: Response) {
  res.json({ success: true, ...(await cleanAuditLog(req.body, req.user!.userId)) });
}

export async function thresholds(req: Request, res: Response) {
  const data = await saveThresholds(req.body, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function getThresholdsHandler(_req: Request, res: Response) {
  const data = await getThresholds();
  res.json({ success: true, data });
}

export async function assignMentorHandler(req: Request, res: Response) {
  const { studentUserId, mentorUserId } = req.body;
  const data = await assignMentor(studentUserId, mentorUserId, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function assignCCHandler(req: Request, res: Response) {
  const { facultyUserId, departmentId, semester, division } = req.body;
  const data = await assignClassCoordinator(facultyUserId, departmentId, semester, division, req.user!.userId);
  res.json({ success: true, ...data });
}

export async function exportUsersHandler(req: Request, res: Response) {
  const csv = await exportUsersCSV(req.user!.userId);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=users.csv");
  res.send(csv);
}

export async function exportCoursesHandler(req: Request, res: Response) {
  const csv = await exportCoursesCSV(req.user!.userId);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=courses.csv");
  res.send(csv);
}

export async function getReportsHandler(req: Request, res: Response) {
  const data = await getReports(req.user!.userId);
  res.json({ success: true, data });
}

export async function generateReportHandler(req: Request, res: Response) {
  const data = await generateReport(req.user!.userId, req.body.type);
  res.status(201).json({ success: true, data });
}

export async function downloadReportHandler(req: Request, res: Response) {
  const userId = req.user!.userId;
  const id = req.params.id as string;
  if (req.query.format === "pdf") return sendPdf(res, await getReportPdf(userId, id), "report.pdf");
  const csv = await getReportFile(userId, id);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=report.csv");
  res.send(csv);
}

export async function runBatchMLHandler(_req: Request, res: Response) {
  const { runBatchPrediction } = require("../services/ml.service");
  const result = await runBatchPrediction();
  res.json({ success: true, data: result });
}

// ─── Division & Batch Handlers ────────────────────────────────

export async function getDivisionsHandler(req: Request, res: Response) {
  const dept = req.params.dept as string;
  const semester = req.query.semester ? parseInt(req.query.semester as string) : undefined;
  const data = await getDivisions(dept, semester, req.user!.userId);
  res.json({ success: true, data });
}

export async function updateDivisionsHandler(req: Request, res: Response) {
  const { divisions } = req.body;
  const data = await updateDivisions(req.params.id as string, divisions, req.user!.userId);
  res.json({ success: true, data });
}

export async function getBatchesHandler(req: Request, res: Response) {
  const dept = req.params.dept as string;
  const semester = req.query.semester ? parseInt(req.query.semester as string) : undefined;
  const division = req.query.division ? (req.query.division as string) : undefined;
  const data = await getBatches(dept, semester, division, req.user!.userId);
  res.json({ success: true, data });
}

export async function autoCreateBatchesHandler(req: Request, res: Response) {
  const { departmentCode, semester, division, batchSize } = req.body;
  const data = await autoCreateBatches(departmentCode, semester, division, batchSize ?? 20, req.user!.userId);
  res.status(201).json({ success: true, data });
}

export async function assignBatchMentorHandler(req: Request, res: Response) {
  const { batchId, mentorUserId } = req.body;
  const data = await assignBatchMentor(batchId, mentorUserId, req.user!.userId);
  res.json({ success: true, data });
}

export async function shareMentorsHandler(req: Request, res: Response) {
  const { departmentCode, semester } = req.body;
  res.json({ success: true, ...(await shareMentors(departmentCode, semester, req.user!.userId)) });
}

export async function assignStudentToBatchHandler(req: Request, res: Response) {
  const { studentUserId, batchId } = req.body;
  const data = await assignStudentToBatch(studentUserId, batchId, req.user!.userId);
  res.json({ success: true, data });
}

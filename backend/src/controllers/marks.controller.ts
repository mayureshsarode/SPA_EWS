import { Request, Response } from "express";
import { getMarksSheet, getStudentMarks, importMarks, saveMarks } from "../services/marks.service";

export async function getMarks(req: Request, res: Response) {
  const offeringId = req.params.offeringId as string;
  const cieNumber = req.params.cieNumber as string;
  const data = await getStudentMarks(offeringId, Number(cieNumber) as 1 | 2 | 3, req.user!.userId);
  res.json({ success: true, data });
}

export async function submitMarks(req: Request, res: Response) {
  const { entries, cieNumber } = req.body;
  const result = await saveMarks(entries, cieNumber, req.user!.userId);
  res.json({ success: true, ...result });
}

export async function marksSheet(req: Request, res: Response) {
  const csv = await getMarksSheet(req.params.offeringId as string, req.user!.userId);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=cie-marks.csv");
  res.send("\ufeff" + csv); // the mark at the start makes Excel read every script correctly
}

export async function importMarksHandler(req: Request, res: Response) {
  res.json({ success: true, data: await importMarks(req.params.offeringId as string, req.body, req.user!.userId) });
}

import { Response } from "express";
import PDFDocument from "pdfkit";

const MARGIN = 40;
const PAD = 4;
const INK = "#0f172a";
const MUTED = "#64748b";
const LINE = "#cbd5e1";

export interface PdfTable {
  heading?: string;
  columns: { title: string; width: number; right?: boolean }[]; // widths are shares of the page width
  rows: unknown[][];
  empty?: string;
}

export interface PdfReport {
  title: string;
  lines?: string[]; // shown under the title
  tables: PdfTable[];
  landscape?: boolean;
}

/** The built-in PDF fonts have only Latin letters; anything else would print as random signs. */
const clean = (value: unknown) =>
  String(value ?? "-").replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/** Builds a printable A4 report: a title, a few lines of text and tables that continue over pages. */
export function buildPdf(report: PdfReport): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    layout: report.landscape ? "landscape" : "portrait",
    margin: MARGIN,
    bufferPages: true, // the page count is known only at the end
    info: { Title: report.title, Creator: "SPA-EWS" },
  });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const width = doc.page.width - 2 * MARGIN;
  const bottom = doc.page.height - MARGIN - 20; // room for the page number

  doc.font("Helvetica-Bold").fontSize(16).fillColor(INK).text(clean(report.title), { width });
  doc.moveDown(0.3).font("Helvetica").fontSize(9.5).fillColor(MUTED);
  for (const line of report.lines ?? []) doc.text(clean(line), { width });

  for (const table of report.tables) {
    doc.y += 14;
    if (doc.y > bottom - 60) doc.addPage(); // no heading alone at the end of a page
    if (table.heading) {
      doc.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(clean(table.heading), MARGIN, doc.y, { width });
      doc.y += 4;
    }
    if (table.rows.length === 0) {
      doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(clean(table.empty ?? "Nothing to show"), MARGIN, doc.y, { width });
      continue;
    }
    const total = table.columns.reduce((sum, c) => sum + c.width, 0);
    const widths = table.columns.map((c) => (c.width / total) * width);

    const row = (cells: string[], bold: boolean) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
      const height = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: widths[i] - 2 * PAD }))) + 2 * PAD;
      if (doc.y + height > bottom) {
        doc.addPage();
        if (!bold) row(table.columns.map((c) => c.title), true); // repeat the header
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
      }
      const y = doc.y;
      if (bold) doc.rect(MARGIN, y, width, height).fill("#f1f5f9");
      let x = MARGIN;
      cells.forEach((c, i) => {
        doc.fillColor(INK).text(c, x + PAD, y + PAD, {
          width: widths[i] - 2 * PAD,
          align: table.columns[i].right ? "right" : "left",
        });
        x += widths[i];
      });
      doc.moveTo(MARGIN, y + height).lineTo(MARGIN + width, y + height).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + height;
    };
    row(table.columns.map((c) => c.title), true);
    for (const cells of table.rows) row(table.columns.map((_, i) => clean(cells[i])), false);
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // otherwise text this low starts a new page
    doc.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text(`SPA-EWS    Page ${i + 1} of ${count}`, MARGIN, doc.page.height - MARGIN, { width, align: "right" });
  }
  doc.end();
  return finished;
}

export function sendPdf(res: Response, file: Buffer, name: string) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename=${name.replace(/[^\w.-]/g, "_")}`);
  res.send(file);
}

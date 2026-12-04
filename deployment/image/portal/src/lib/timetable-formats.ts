/**
 * Course scheduling: a timetable as Excel (.xlsx), Word (.docx) or PDF. Server only (exceljs, docx and pdfkit run in Node).
 * Every format is made from the same ExportDoc: the rows of exportRecords (lined up with COLUMNS) and, for one room, instructor, subject
 * or student group, its week laid out exactly as the Timetable page lays it out. CSV and calendar files are in timetable-export.ts.
 */
import {
  AlignmentType, Document, Footer, Header, PageNumber, PageOrientation, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun,
  WidthType,
} from "docx";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { type Block, DAY_NAME, hasClash, time12 } from "./timetable";
import { COLUMNS, type Value } from "./timetable-export";

export type ExportDoc = {
  title: string;              // "Fixed draft 3 (Fall 2026)"
  scope: string | null;       // "Room BGSC-BG104"; null = the whole timetable
  generated: string;          // "Exported Dec 4, 2026, 4:30 PM by aakashj@digiworks.ai"
  records: Value[][];         // lined up with COLUMNS
  week: { days: string[]; blocks: Block[]; lo: number; hi: number } | null;   // only for one room, instructor, subject or group
};

const subtitle = (d: ExportDoc) => [d.scope ?? "Whole timetable", `${d.records.length} section${d.records.length === 1 ? "" : "s"}`, d.generated].join("  ·  ");
const text = (v: Value) => (v == null ? "" : String(v));

// Word and PDF have a page's width, so they show the columns a reader needs; Excel and CSV keep every column.
const PRINT = ["Section", "Title", "Days", "Start", "End", "Room", "Instructor", "Enrolled", "Changed", "Problems"] as const;
const PRINT_AT = PRINT.map((c) => COLUMNS.indexOf(c));
const PRINT_WEIGHT = [8, 20, 7, 6, 6, 9, 11, 5, 5, 14];   // relative column widths

/* ------------------------------------------------------------------ Excel */

const XLSX_WIDTH: Record<string, number> = {
  Section: 13, Course: 10, Title: 34, Days: 13, Start: 9, End: 9, Room: 14, Instructor: 20, Enrolled: 9, Delivery: 14,
  "Part of term": 14, Changed: 9, "What changed": 36, Problems: 30,
};

/** One sheet: a title, what it shows, then a frozen, filterable table of every column. Cells are text or numbers, never formulas. */
export async function toXlsx(d: ExportDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ask Digi";
  wb.created = new Date();
  const ws = wb.addWorksheet("Timetable", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.addRow([d.title]).font = { bold: true, size: 14 };
  ws.addRow([subtitle(d)]).font = { color: { argb: "FF5B6475" } };
  ws.addRow([]);
  const head = ws.addRow([...COLUMNS]);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF11204B" } }; c.alignment = { vertical: "middle" }; });
  for (const r of d.records) ws.addRow(r.map((v) => (v == null ? "" : v)));
  ws.columns.forEach((col, i) => { col.width = XLSX_WIDTH[COLUMNS[i]] ?? 12; });
  const wrap = [COLUMNS.indexOf("What changed") + 1, COLUMNS.indexOf("Problems") + 1];
  ws.eachRow((row, n) => { if (n > 4) for (const c of wrap) row.getCell(c).alignment = { wrapText: true, vertical: "top" }; });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: COLUMNS.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------ Word */

const cellPara = (s: string, bold = false) => new Paragraph({ children: [new TextRun({ text: s, bold, size: 16, font: "Calibri" })] });

/** Landscape, a title and what it shows, then one table (its header repeats on every page), page numbers at the foot. */
export async function toDocx(d: ExportDoc): Promise<Buffer> {
  const total = PRINT_WEIGHT.reduce((a, b) => a + b, 0);
  const width = (i: number) => ({ size: Math.round((PRINT_WEIGHT[i] / total) * 100), type: WidthType.PERCENTAGE });
  const header = new TableRow({
    tableHeader: true,
    children: PRINT.map((c, i) => new TableCell({ width: width(i), shading: { type: ShadingType.CLEAR, color: "auto", fill: "11204B" },
      children: [new Paragraph({ children: [new TextRun({ text: c, bold: true, size: 16, color: "FFFFFF", font: "Calibri" })] })] })),
  });
  const rows = d.records.map((r, n) => new TableRow({
    cantSplit: true,
    children: PRINT_AT.map((at, i) => new TableCell({
      width: width(i), shading: n % 2 ? { type: ShadingType.CLEAR, color: "auto", fill: "F4F6FA" } : undefined,
      children: [cellPara(text(r[at]))],
    })),
  }));
  const doc = new Document({
    creator: "Ask Digi", title: d.title, description: subtitle(d),
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: "Ask Digi · Course scheduling", size: 16, color: "5B6475" })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], size: 16, color: "5B6475" })] })] }) },
      children: [
        new Paragraph({ children: [new TextRun({ text: d.title, bold: true, size: 32, font: "Calibri" })] }),
        new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: subtitle(d), size: 18, color: "5B6475", font: "Calibri" })] }),
        d.records.length
          ? new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [header, ...rows] })
          : new Paragraph({ children: [new TextRun({ text: "No sections in this view." })] }),
      ],
    }],
  });
  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ PDF */

const INK = "#11204B", MUTED = "#5B6475", LINE = "#D8DEEA", FILL = "#EEF1F6", CLASH = "#C0262D", HEAD = "#11204B";
const M = 36;                      // page margin (pt)
const W = 792 - 2 * M, H = 612 - 2 * M;   // US Letter, landscape

function pageHeader(doc: PDFKit.PDFDocument, d: ExportDoc) {
  doc.font("Helvetica-Bold").fontSize(15).fillColor(INK).text(d.title, M, M, { width: W, lineBreak: false });
  doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(subtitle(d), M, M + 20, { width: W, lineBreak: false });
  return M + 40;
}

/** The week, as on the Timetable page: a column per day, hours down the side, a box per class (side by side when they overlap). */
function weekPage(doc: PDFKit.PDFDocument, d: ExportDoc, week: NonNullable<ExportDoc["week"]>) {
  const top = pageHeader(doc, d) + 6, left = M + 42, bottom = M + H - 14;
  const colW = (M + W - left) / week.days.length, span = week.hi - week.lo, y = (min: number) => top + 16 + ((min - week.lo) / span) * (bottom - top - 16);
  doc.lineWidth(0.5);
  week.days.forEach((day, i) => {
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK).text(DAY_NAME[day], left + i * colW, top, { width: colW, align: "center", lineBreak: false });
    doc.moveTo(left + i * colW, top + 14).lineTo(left + i * colW, bottom).strokeColor(LINE).stroke();
  });
  doc.moveTo(M + W, top + 14).lineTo(M + W, bottom).strokeColor(LINE).stroke();
  for (let t = week.lo; t <= week.hi; t += 60) {
    doc.moveTo(left, y(t)).lineTo(M + W, y(t)).strokeColor(LINE).dash(2, { space: 2 }).stroke().undash();
    const hh = `${String(Math.floor(t / 60)).padStart(2, "0")}:00`;
    doc.font("Helvetica").fontSize(7).fillColor(MUTED).text(time12(hh), M, y(t) - 3.5, { width: 38, align: "right", lineBreak: false });
  }
  for (const b of week.blocks) {
    const i = week.days.indexOf(b.day);
    if (i < 0) continue;
    const w = colW / b.lanes, x = left + i * colW + b.lane * w + 1.5, y0 = y(b.start) + 1, h = Math.max(y(b.end) - y(b.start) - 2, 8);
    const clash = b.members.some(hasClash), m = b.members[0];
    doc.roundedRect(x, y0, w - 3, h, 2.5).lineWidth(clash ? 1.4 : 0.6).fillAndStroke(FILL, clash ? CLASH : "#AEB6C6");
    const names = b.members.map((s) => s.id.replace(/^\d{4}[A-Z]{2}-/, "").replace(/^([A-Z]+)(\d+)-?/, "$1 $2 ")).join(" / ");
    const lines = [m.start && m.end ? `${time12(m.start)}–${time12(m.end)}` : "", m.instructor ?? "", m.room ?? ""].filter(Boolean).join("\n");
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor(INK).text(names, x + 3, y0 + 2.5, { width: w - 9, height: 8, lineBreak: false, ellipsis: true });
    if (h > 16) doc.font("Helvetica").fontSize(6).fillColor(MUTED).text(lines, x + 3, y0 + 11, { width: w - 9, height: h - 13, ellipsis: true });
  }
  doc.font("Helvetica").fontSize(7).fillColor(MUTED)
    .text("Red outline: a real clash on that class. Classes taught together are one box.", M, bottom + 3, { width: W, lineBreak: false });
}

/** The sections as a table that runs over as many pages as it needs, its header repeated on each page. */
function tablePages(doc: PDFKit.PDFDocument, d: ExportDoc, first: boolean) {
  const total = PRINT_WEIGHT.reduce((a, b) => a + b, 0), widths = PRINT_WEIGHT.map((w) => (w / total) * W);
  const pad = 3, size = 7;
  let y = 0;
  const head = () => {
    y = pageHeader(doc, d);
    doc.rect(M, y, W, 15).fill(HEAD);
    let x = M;
    PRINT.forEach((c, i) => { doc.font("Helvetica-Bold").fontSize(size).fillColor("#FFFFFF").text(c, x + pad, y + 4.5, { width: widths[i] - 2 * pad, lineBreak: false }); x += widths[i]; });
    y += 15;
  };
  if (!first) doc.addPage();
  head();
  if (!d.records.length) { doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("No sections in this view.", M, y + 8); return; }
  d.records.forEach((r, n) => {
    doc.font("Helvetica").fontSize(size);
    const cells = PRINT_AT.map((at) => text(r[at]));
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(c || " ", { width: widths[i] - 2 * pad }))) + 2 * pad;
    if (y + h > M + H - 12) { doc.addPage(); head(); }
    if (n % 2) doc.rect(M, y, W, h).fill("#F4F6FA");
    let x = M;
    cells.forEach((c, i) => {
      const problem = PRINT[i] === "Problems" && c;
      doc.font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(problem ? CLASH : INK).text(c, x + pad, y + pad, { width: widths[i] - 2 * pad });
      x += widths[i];
    });
    doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.3).strokeColor(LINE).stroke();
    y += h;
  });
}

/** US Letter, landscape: the week first when the export is for one room, instructor, subject or group, then the sections as a table. */
export function toPdf(d: ExportDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", layout: "landscape", margin: M, bufferPages: true,
      info: { Title: d.title, Author: "Ask Digi", Subject: d.scope ?? "Whole timetable" } });
    const parts: Buffer[] = [];
    doc.on("data", (c: Buffer) => parts.push(c));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
    if (d.week && d.week.blocks.length) weekPage(doc, d, d.week);
    tablePages(doc, d, !(d.week && d.week.blocks.length));
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0;   // the footer sits in the margin; without this pdfkit would start a new page for it
      doc.font("Helvetica").fontSize(7).fillColor(MUTED)
        .text(`Ask Digi · Course scheduling  ·  Page ${i + 1} of ${range.count}`, M, 612 - M + 12, { width: W, align: "right", lineBreak: false });
    }
    doc.end();
  });
}

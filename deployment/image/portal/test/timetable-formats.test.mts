import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { baseName, COLUMNS, exportRecords, firstMeeting, toCsv, toIcs } = await import("@/lib/timetable-export");
const { toDocx, toPdf, toXlsx } = await import("@/lib/timetable-formats");
const { hours, layout } = await import("@/lib/timetable");
const ExcelJS = (await import("exceljs")).default;

const row = (id: string, extra = {}) => ({
  id, course: "ACCT2113", title: "Financial Accounting", days: "TR", start: "09:25", end: "10:40", room: "DEMAT-D242", roomType: "lecture",
  instructor: "J. Carter", enrolled: 21, seats: 25, mode: "IN_PERSON", needsTime: true, half: null, together: null, reason: null, problems: [],
  firstDate: "2026-08-24", lastDate: "2026-12-11", ...extra,
});
const title = (r: string) => (r === "ROOM_DOUBLE_BOOKED" ? "Room double-booked" : r);
const ROWS = [
  row("2026FA-ACCT2113-B"),
  row("2026FA-BIOL1013-A", { course: "BIOL1013", title: "General Biology, with lab; \"intro\"", days: "MWF", start: "08:00", end: "08:50", problems: [{ rule: "ROOM_DOUBLE_BOOKED", basis: "real" }] }),
  row("2026FA-NURS3000-X", { days: null, start: null, end: null, needsTime: false, mode: "ONLINE_ASYNC" }),
];

describe("timetable exports: shared rows and names", () => {
  test("every format is made from the same rows, lined up with the columns", () => {
    const recs = exportRecords(ROWS, null, title);
    assert.equal(recs.length, 3);
    for (const r of recs) assert.equal(r.length, COLUMNS.length);
    assert.equal(recs[1][COLUMNS.indexOf("Problems")], "Room double-booked");
    // CSV is still exactly what it was: header + one line per section
    assert.equal(toCsv(ROWS, null, title).replace(/^﻿/, "").trim().split("\r\n").length, 4);
  });

  test("file names are plain ASCII, with the view after the timetable", () => {
    assert.equal(baseName("Newman's original (Fall 2026)"), "Newmans-original-Fall-2026");
    assert.equal(baseName("Fixed draft 3 (Fall 2026)", "BGSC-BG104"), "Fixed-draft-3-Fall-2026-BGSC-BG104");
    assert.equal(baseName("Fixed draft 3 (Fall 2026)", ""), "Fixed-draft-3-Fall-2026");
  });
});

describe("calendar (.ics)", () => {
  test("a class starts on its first meeting day on or after its first date", () => {
    assert.equal(firstMeeting("2026-08-24", "TR"), "2026-08-25");   // Mon 24 Aug -> Tue 25 Aug
    assert.equal(firstMeeting("2026-08-24", "MWF"), "2026-08-24");
    assert.equal(firstMeeting("2026-08-29", "R"), "2026-09-03");    // Sat -> next Thu
  });

  test("one weekly event per section with a set time, at campus time, until its last date", () => {
    const ics = toIcs(ROWS, "Fixed draft 3 (Fall 2026)", new Date("2026-12-04T10:00:00Z"));
    assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
    assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2, "the online section with no set time is left out");
    assert.match(ics, /DTSTART;TZID=America\/Chicago:20260825T092500\r\nDTEND;TZID=America\/Chicago:20260825T104000/);
    assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261211T235959Z/);
    assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261211T235959Z/);
    assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:America\/Chicago/);
  });

  test("text is escaped and long lines are folded", () => {
    const ics = toIcs(ROWS, "x", new Date("2026-12-04T10:00:00Z"));
    const unfolded = ics.replace(/\r\n /g, "");
    assert.ok(unfolded.includes("SUMMARY:BIOL 1013 A General Biology\\, with lab\\; \"intro\""));
    for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  });
});

describe("Excel, Word and PDF files", () => {
  const blocks = layout(ROWS);
  const [lo, hi] = hours(blocks);
  const doc = (scoped: boolean) => ({
    title: "Fixed draft 3 (Fall 2026)", scope: scoped ? "Room DEMAT-D242" : null, generated: "Exported Dec 4, 2026, 4:00 AM",
    records: exportRecords(ROWS, null, title), week: scoped ? { days: ["M", "T", "W", "R", "F"], blocks, lo, hi } : null,
  });

  test("Excel opens with a title, a filterable header and one row per section, as text and numbers, never formulas", async () => {
    const buf = await toXlsx({ ...doc(false), records: [...exportRecords(ROWS, null, title), ["=HYPERLINK(\"x\")", ...Array(COLUMNS.length - 1).fill("")]] });
    assert.equal(buf.subarray(0, 2).toString(), "PK");   // a zip, as every .xlsx is
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);   // exceljs's Buffer type is older than Node's
    const ws = wb.getWorksheet("Timetable")!;
    assert.equal(ws.getCell("B1").value, "Fixed draft 3 (Fall 2026)", "the title sits beside the logo");
    assert.equal(ws.getImages().length, 1, "Newman's logo is at the top");
    assert.deepEqual((ws.getRow(4).values as unknown[]).slice(1), [...COLUMNS]);
    assert.equal(ws.getCell("A5").value, "ACCT 2113 B");
    assert.equal(ws.getCell("I5").value, 21);
    const sneaky = ws.getCell("A8");
    assert.equal(sneaky.type, ExcelJS.ValueType.String, "a cell starting with = stays text");
    assert.ok(ws.autoFilter);
  });

  test("Word is a real .docx with the title and the sections", async () => {
    const buf = await toDocx(doc(true));
    assert.equal(buf.subarray(0, 2).toString(), "PK");
    const { default: JSZip } = await import("jszip");
    const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
    assert.ok(xml.includes("Fixed draft 3 (Fall 2026)") && xml.includes("ACCT 2113 B") && xml.includes("Room DEMAT-D242"));
    assert.ok(xml.includes('w:orient="landscape"'));
    assert.ok(Object.keys((await JSZip.loadAsync(buf)).files).some((f) => f.startsWith("word/media/")), "Newman's logo is in the file");
  });

  test("PDF: a week page then the table for one room; just the table for the whole timetable", async () => {
    const pages = (b: Buffer) => (b.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    const one = await toPdf(doc(true));
    const all = await toPdf(doc(false));
    for (const b of [one, all]) assert.equal(b.subarray(0, 5).toString(), "%PDF-");
    assert.equal(pages(one), 2);
    assert.equal(pages(all), 1);
    // the logo is embedded once, however many pages there are
    assert.equal((one.toString("latin1").match(/\/Subtype\s*\/Image/g) ?? []).length, 1);
  });
});

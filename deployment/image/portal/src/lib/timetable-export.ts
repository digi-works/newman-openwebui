/**
 * Course scheduling: a timetable as a CSV file that opens in Excel, one row per section. For a draft, each row also says whether it
 * differs from the timetable it was made from, and what changed. Pure (no database), so it can be tested on its own.
 */
import { sectionName } from "./scheduling-issues";
import { DAY_NAME, type Meeting, time12 } from "./timetable";

export const COLUMNS = [
  "Section", "Course", "Title", "Days", "Start", "End", "Room", "Instructor", "Enrolled", "Delivery", "Part of term",
  "Changed", "What changed", "Problems",
] as const;

const DELIVERY: Record<string, string> = { IN_PERSON: "In person", ONLINE_LIVE: "Online, live", ONLINE_ASYNC: "Online, own time", ARRANGED: "Flexible schedule" };

/** One cell. Quoted when needed; a leading = + - @ is neutralised so Excel never runs a cell as a formula. */
export function cell(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

type Base = Map<string, { days: string | null; start: string | null; room: string | null; instructor: string | null }>;

function changed(m: Meeting, base: Base | null): [string, string] {
  if (!base) return ["", ""];
  const b = base.get(m.id);
  if (!b) return ["New", "Not in the timetable it was made from"];
  const what: string[] = [];
  if ((b.days ?? "") !== (m.days ?? "") || (b.start ?? "") !== (m.start ?? "")) what.push("time");
  if ((b.room ?? "") !== (m.room ?? "")) what.push("room");
  if ((b.instructor ?? "") !== (m.instructor ?? "")) what.push("instructor");
  return what.length ? ["Yes", m.reason ?? `New ${what.join(" and ")}`] : ["", ""];
}

export type Value = string | number | null;

/**
 * The rows every download is made from (CSV, Excel, Word, PDF), one per section in section order, lined up with COLUMNS. Values are
 * plain: a cell is made safe for its format by the format (cell() for CSV).
 */
export function exportRecords(rows: Meeting[], base: Base | null, ruleTitle: (rule: string) => string): Value[][] {
  return [...rows].sort((a, b) => a.id.localeCompare(b.id)).map((m) => {
    const [isChanged, what] = changed(m, base);
    const real = m.problems.filter((p) => p.basis === "real").map((p) => ruleTitle(p.rule));
    return [
      sectionName(m.id), m.course, m.title,
      // a class whose days meet at different times lists each ("Mon / Tue", "8:00am / 6:00pm"), NU-123
      ...(m.meetings?.length
        ? [m.meetings.map((x) => x.days.split("").map((d) => DAY_NAME[d] ?? d).join(" ")).join(" / "), m.meetings.map((x) => time12(x.start)).join(" / "), m.meetings.map((x) => time12(x.end)).join(" / ")]
        : [m.days ? m.days.split("").map((d) => DAY_NAME[d]).join(" ") : "", m.start ? time12(m.start) : "", m.end ? time12(m.end) : ""]),
      m.room, m.instructor, m.enrolled, DELIVERY[m.mode] ?? m.mode,
      m.half === "first" ? "First 8 weeks" : m.half === "second" ? "Second 8 weeks" : "Whole term",
      isChanged, what, [...new Set(real)].join("; "),
    ];
  });
}

/** The whole file: a byte-order mark (so Excel reads accents right), the header, then one row per section in section order. */
export function toCsv(rows: Meeting[], base: Base | null, ruleTitle: (rule: string) => string): string {
  const lines = [COLUMNS.join(","), ...exportRecords(rows, base, ruleTitle).map((r) => r.map(cell).join(","))];
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ calendar (.ics) */

const ICS_DAY: Record<string, string> = { M: "MO", T: "TU", W: "WE", R: "TH", F: "FR", S: "SA", U: "SU" };
const JS_DAY: Record<string, number> = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };

// RFC 5545 text: backslash, semicolon, comma and line breaks escaped; lines folded at 75 octets
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** The first date on or after `from` (YYYY-MM-DD) that falls on one of the meeting days (MTWRF...). */
export function firstMeeting(from: string, days: string): string | null {
  const want = new Set([...days].map((d) => JS_DAY[d]));
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < 7; i++, d.setUTCDate(d.getUTCDate() + 1)) if (want.has(d.getUTCDay())) return d.toISOString().slice(0, 10);
  return null;
}

// Newman's clock (America/Chicago), so calendar apps place classes at campus time wherever the viewer is
const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:America/Chicago",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

/**
 * A timetable as a calendar file (Outlook, Google, Apple): one weekly repeating event per section that meets at a set time, from its first
 * meeting day to its last date, at campus time. Sections with no set time or no dates are left out (they have nothing to put on a calendar).
 */
export function toIcs(rows: Meeting[], calendarName: string, now = new Date()): string {
  const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DigiWorks//Ask Digi course scheduling//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(calendarName)}`, "X-WR-TIMEZONE:America/Chicago", ...VTIMEZONE];
  for (const m of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!m.days || !m.start || !m.end || !m.firstDate || !m.lastDate) continue;
    const first = firstMeeting(m.firstDate, m.days);
    if (!first || first > m.lastDate) continue;
    const local = (date: string, hhmm: string) => `${date.replace(/-/g, "")}T${hhmm.replace(":", "")}00`;
    out.push(
      "BEGIN:VEVENT",
      `UID:${m.id}@digi-course-scheduling`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;TZID=America/Chicago:${local(first, m.start)}`,
      `DTEND;TZID=America/Chicago:${local(first, m.end)}`,
      // UNTIL in UTC; the end of the last day in Chicago is always before 06:00 UTC the next day
      `RRULE:FREQ=WEEKLY;BYDAY=${[...m.days].map((d) => ICS_DAY[d]).join(",")};UNTIL=${m.lastDate.replace(/-/g, "")}T235959Z`,
      `SUMMARY:${icsText(`${sectionName(m.id)} ${m.title}`)}`,
      ...(m.room ? [`LOCATION:${icsText(m.room)}`] : []),
      `DESCRIPTION:${icsText([m.instructor && `Instructor: ${m.instructor}`, m.enrolled != null && `Enrolled: ${m.enrolled}`].filter(Boolean).join("\n"))}`,
      "END:VEVENT",
    );
  }
  out.push("END:VCALENDAR");
  return out.map(fold).join("\r\n") + "\r\n";
}

/** "2026FA" -> "Fall 2026" */
export function termName(term: string): string {
  const m = /^(\d{4})(FA|SP|SU|WI)$/.exec(term);
  return m ? `${{ FA: "Fall", SP: "Spring", SU: "Summer", WI: "Winter" }[m[2]]} ${m[1]}` : term;
}

/**
 * Plain names for a term's timetables: the university's own is "Newman's original (Fall 2026)"; drafts are numbered 1, 2, 3 per term in
 * the order they were made: "Fixed draft 1 (Fall 2026)" from the solver, "Edited draft 2 (Fall 2026)" from a change by hand. A newer file of
 * the term, imported later, is "Newman's original, update 2 (Fall 2026)".
 */
export function runLabels(runs: { id: number; term: string; kind: string }[]): Map<number, { label: string; number: number | null }> {
  const out = new Map<number, { label: string; number: number | null }>();
  const seen = new Map<string, number>(), files = new Map<string, number>();
  for (const r of [...runs].sort((a, b) => a.id - b.id)) {
    const term = termName(r.term);
    if (r.kind === "rollover") {   // the new term's starting point, carried over from an earlier term (Plan next term)
      out.set(r.id, { label: `Original Rollover (${term})`, number: null });   // NU-118
      continue;
    }
    if (r.kind === "actual-timetable") {   // each import of the university's file is another original; the first keeps the plain name
      const k = (files.get(r.term) ?? 0) + 1;
      files.set(r.term, k);
      out.set(r.id, { label: k === 1 ? `Newman's original (${term})` : `Newman's original, update ${k} (${term})`, number: null });
      continue;
    }
    const n = (seen.get(r.term) ?? 0) + 1;
    seen.set(r.term, n);
    out.set(r.id, { label: `${r.kind === "edit" ? "Edited" : "Fixed"} draft ${n} (${term})`, number: n });
  }
  return out;
}

/** "Newman's original (Fall 2026)" -> "Newmans-original-Fall-2026"; parts are joined with "-", e.g. the draft and the room shown. */
export const baseName = (...parts: string[]) =>
  parts.map((p) => p.replace(/['’]/g, "").replace(/[^\w ]/g, " ").trim().replace(/\s+/g, "-")).filter(Boolean).join("-");

/** "Newman's original (Fall 2026)" -> "Newmans-original-Fall-2026.csv"; "Fixed draft 1 (Fall 2026)" -> "Fixed-draft-1-Fall-2026.csv" */
export const fileName = (label: string) => `${label.replace(/[^\w ]/g, "").trim().replace(/\s+/g, "-")}.csv`;

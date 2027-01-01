/**
 * Term data > Classes as a spreadsheet-like table (NU-99 to NU-112): every column can be shown or hidden, sorted and moved, one Filter
 * menu picks values in any column, the search takes several comma-separated terms, and the columns shown can be kept as a named view.
 * Pure: the page renders it, the tests check it.
 */
import type { TermClass } from "./course-scheduling";
import { sectionName } from "./scheduling-issues";
import { MODE, ROOM_TYPE, runsText, startWeek, weekText } from "./term-data";
import { DAY_NAME, DAYS, time12 } from "./timetable";

export type ColKey =
  | "course" | "number" | "section" | "title" | "day" | "start" | "end" | "room" | "instructor"
  | "enrolled" | "seats" | "roomType" | "modality" | "starts" | "institute" | "status";

/** One meeting pattern: "MW" 09:00–09:50. A class has one, or several when its days have different times (NU-101). */
export type Meeting = { days: string; start: string; end: string };

export function meetingsOf(c: TermClass): Meeting[] {
  if (c.meetings?.length) return c.meetings;
  return c.days && c.start && c.end ? [{ days: c.days, start: c.start, end: c.end }] : [];
}

const dayText = (d: string) => d.split("").map((x) => DAY_NAME[x] ?? x).join(" ");
/** "NSG", "4053", "A" from 2026FA-NSG4053-A. */
export function courseParts(id: string): { course: string; number: string; section: string } {
  const m = /^\d{4}[A-Z]{2}-([A-Z]+)(\d+)-(\w+)$/.exec(id);
  return m ? { course: m[1]!, number: m[2]!, section: m[3]! } : { course: sectionName(id), number: "", section: "" };
}

export const STATUS = { offered: "Offered", dropped: "No longer offered" } as const;

export type Column = {
  key: ColKey;
  label: string;
  /** The cell as text: one line, or one line a meeting when the days have different times. Also what search, filter and export use. */
  lines: (c: TermClass) => string[];
  /** How the column sorts: text, number, or by the first meeting's day or time. */
  sort: (c: TermClass) => string | number | null;   // null: empty, always sorted last
  /** Offered in the Filter menu (columns with a short list of values). */
  filter: boolean;
};

const one = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? [] : [String(v)]);
const firstDay = (c: TermClass) => { const m = meetingsOf(c)[0]; return m ? DAYS.indexOf(m.days[0] as (typeof DAYS)[number]) * 10000 + Number(m.start.replace(":", "")) : null; };

export const COLUMNS: Column[] = [
  { key: "course", label: "Course", lines: (c) => one(courseParts(c.id).course), sort: (c) => courseParts(c.id).course, filter: true },
  { key: "number", label: "Number", lines: (c) => one(courseParts(c.id).number), sort: (c) => Number(courseParts(c.id).number) || 0, filter: false },
  { key: "section", label: "Section", lines: (c) => one(courseParts(c.id).section), sort: (c) => courseParts(c.id).section, filter: true },
  { key: "title", label: "Title", lines: (c) => one(c.title), sort: (c) => c.title.toLowerCase(), filter: false },
  { key: "day", label: "Day", lines: (c) => meetingsOf(c).map((m) => dayText(m.days)), sort: firstDay, filter: true },
  { key: "start", label: "Start time", lines: (c) => meetingsOf(c).map((m) => time12(m.start)), sort: (c) => meetingsOf(c)[0]?.start ?? null, filter: true },
  { key: "end", label: "End time", lines: (c) => meetingsOf(c).map((m) => time12(m.end)), sort: (c) => meetingsOf(c)[0]?.end ?? null, filter: true },
  { key: "room", label: "Room", lines: (c) => one(c.room), sort: (c) => c.room, filter: true },
  { key: "instructor", label: "Instructor", lines: (c) => one(c.instructor), sort: (c) => c.instructor, filter: true },
  { key: "enrolled", label: "Enrolled", lines: (c) => one(c.enrolled), sort: (c) => c.enrolled, filter: false },
  { key: "seats", label: "Seat limit", lines: (c) => one(c.seats), sort: (c) => c.seats, filter: false },
  { key: "roomType", label: "Room type", lines: (c) => one(c.roomType ? ROOM_TYPE[c.roomType] ?? c.roomType : null), sort: (c) => c.roomType, filter: true },
  { key: "modality", label: "Modality", lines: (c) => one(MODE[c.mode] ?? c.mode), sort: (c) => MODE[c.mode] ?? c.mode, filter: true },
  { key: "starts", label: "Starts", lines: (c) => { const w = startWeek(c); return w ? [weekText(w)] : one(runsText(c)); }, sort: (c) => startWeek(c) || null, filter: true },
  { key: "institute", label: "Institute", lines: (c) => one(c.institute), sort: (c) => c.institute ?? null, filter: true },
  { key: "status", label: "Status", lines: (c) => [c.offered ? STATUS.offered : STATUS.dropped], sort: (c) => (c.offered ? 0 : 1), filter: true },
];
export const COLUMN = Object.fromEntries(COLUMNS.map((c) => [c.key, c])) as Record<ColKey, Column>;

/** A named set of columns, in order. The three built in ones can't be deleted; saved ones live in this browser. */
export type View = { name: string; columns: ColKey[]; builtIn?: boolean };
export const DEFAULT_VIEW: View = { name: "Default view", builtIn: true, columns: ["course", "number", "section", "day", "start", "end", "room", "instructor"] };
export const BUILT_IN_VIEWS: View[] = [
  DEFAULT_VIEW,
  { name: "Instructor view", builtIn: true, columns: ["instructor", "course", "number", "section", "day", "start", "end", "room"] },
  { name: "Room view", builtIn: true, columns: ["room", "day", "start", "end", "course", "number", "section", "instructor"] },
];
const KEYS = new Set<string>(COLUMNS.map((c) => c.key));
/** Saved views read back from storage: anything unknown or broken is dropped rather than trusted. */
export function parseViews(raw: string | null): View[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.flatMap((x) => {
      const cols = Array.isArray(x?.columns) ? [...new Set((x.columns as unknown[]).filter((k): k is ColKey => typeof k === "string" && KEYS.has(k)))] : [];
      return typeof x?.name === "string" && x.name.trim() && cols.length ? [{ name: x.name.trim().slice(0, 40), columns: cols }] : [];
    }).slice(0, 20);
  } catch { return []; }
}

/** The columns last shown, read back from storage; null when there is nothing usable. */
export function parseColumns(raw: string | null): ColKey[] | null {
  try {
    const v = JSON.parse(raw ?? "null");
    const cols = Array.isArray(v) ? [...new Set(v.filter((k): k is ColKey => typeof k === "string" && KEYS.has(k)))] : [];
    return cols.length ? cols : null;
  } catch { return null; }
}

/** Filters: for each column, the values kept ("" = empty). A column with no entry keeps everything. */
export type Filters = Partial<Record<ColKey, string[]>>;
export const EMPTY = "";
/** Offered classes only, until someone changes the Status filter. */
export const DEFAULT_FILTERS: Filters = { status: [STATUS.offered] };

/** The search box: "NSG 4053, Smith, EH120" finds rows matching any of the terms (course, section, title, room or instructor). */
export function searchTerms(q: string): string[] {
  return [...new Set(q.split(",").map((t) => t.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean))];
}
function haystack(c: TermClass): string {
  const p = courseParts(c.id);
  return [c.id, sectionName(c.id), `${p.course}${p.number}`, `${p.course} ${p.number}`, c.title, c.room, c.instructor].filter(Boolean).join(" | ").toLowerCase();
}

const valuesOf = (c: TermClass, k: ColKey) => { const l = COLUMN[k].lines(c); return l.length ? l : [EMPTY]; };

export function applyTable(rows: TermClass[], q: string, filters: Filters, sort: { key: ColKey; dir: 1 | -1 } | null): TermClass[] {
  const terms = searchTerms(q);
  const active = (Object.entries(filters) as [ColKey, string[]][]).filter(([, v]) => v && v.length);
  const out = rows.filter((c) => {
    if (terms.length) { const h = haystack(c); if (!terms.some((t) => h.includes(t))) return false; }
    return active.every(([k, keep]) => valuesOf(c, k).some((v) => keep.includes(v)));
  });
  if (sort) {
    const f = COLUMN[sort.key].sort;
    out.sort((a, b) => {
      const x = f(a), y = f(b);
      if (x === null || y === null) return x === y ? a.id.localeCompare(b.id) : x === null ? 1 : -1;   // empty cells last, either way
      const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return d * sort.dir || a.id.localeCompare(b.id);
    });
  }
  return out;
}

/** The Filter menu's choices for one column, with how many rows each keeps, given the other filters and the search. */
export function filterOptions(rows: TermClass[], key: ColKey, q: string, filters: Filters): { value: string; n: number }[] {
  const others = { ...filters }; delete others[key];
  const m = new Map<string, number>();
  for (const c of applyTable(rows, q, others, null)) for (const v of new Set(valuesOf(c, key))) m.set(v, (m.get(v) ?? 0) + 1);
  const col = COLUMN[key];
  const order = (v: string) => { const c = rows.find((r) => valuesOf(r, key).includes(v)); return c ? col.sort(c) : 0; };
  return [...m.entries()].map(([value, n]) => ({ value, n }))
    .sort((a, b) => (a.value === EMPTY ? 1 : b.value === EMPTY ? -1 : 0) || (key === "day" || key === "start" || key === "end" || key === "starts"
      ? String(order(a.value)).localeCompare(String(order(b.value)), undefined, { numeric: true }) : a.value.localeCompare(b.value, undefined, { numeric: true })));
}

/** Moves column `from` to where `to` is (drag and drop in the header). */
export function moveColumn(cols: ColKey[], from: ColKey, to: ColKey): ColKey[] {
  if (from === to || !cols.includes(from) || !cols.includes(to)) return cols;
  const out = cols.filter((c) => c !== from);
  out.splice(out.indexOf(to) + (cols.indexOf(from) < cols.indexOf(to) ? 1 : 0), 0, from);
  return out;
}

/** The rows as the table shows them, for the Export button: a header, then one row a class (several meetings joined by " / "). */
export function tableRecords(rows: TermClass[], cols: ColKey[]): string[][] {
  return [cols.map((k) => COLUMN[k].label), ...rows.map((c) => cols.map((k) => COLUMN[k].lines(c).join(" / ")))];
}

export function toCsvText(records: string[][]): string {
  const cell = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);   // a leading = + - @ would run as a formula in Excel
  return "\uFEFF" + records.map((r) => r.map((v) => { const s = cell(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n") + "\r\n";
}

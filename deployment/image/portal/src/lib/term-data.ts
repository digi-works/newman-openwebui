/**
 * Course scheduling, Term data tabs (screen 2 of the plan): pure helpers to mark what is missing and what is guessed, and to filter.
 * No database; the rows come from termData in course-scheduling.ts.
 */
import type { TermClass, TermInstructor, TermRoom } from "./course-scheduling";
import { sectionName } from "./scheduling-issues";

export type Gap = "instructor" | "time" | "room";

/** What a class still needs: an instructor (Staff TBD), a time (it should meet at one), a room (it meets in person at a time). */
export function gaps(c: TermClass): Gap[] {
  if (!c.offered) return [];
  const out: Gap[] = [];
  if (!c.instructor) out.push("instructor");
  if (c.needsTime && !c.days) out.push("time");
  if (c.roomType && c.days && !c.room) out.push("room");
  return out;
}

export const guessed = (c: TermClass) => c.seatsGuessed || c.roomTypeGuessed || c.labOfGuessed;

export type ClassFilter = "all" | "gaps" | "guessed" | "dropped";
export type RoomFilter = "all" | "guessed";
export type InstructorFilter = "all" | "full" | "room" | "over" | "guessed" | "no-time";

const has = (hay: (string | null | undefined)[], q: string) => !q || hay.some((h) => h && h.toLowerCase().includes(q));

export function filterClasses(rows: TermClass[], f: ClassFilter, query: string): TermClass[] {
  const q = query.trim().toLowerCase();
  return rows.filter((c) => {
    if (f === "dropped" ? c.offered : !c.offered) return false;
    if (f === "gaps" && !gaps(c).length) return false;
    if (f === "guessed" && !guessed(c)) return false;
    return has([c.id, sectionName(c.id), c.title, c.room, c.instructor], q);
  });
}

export function filterRooms(rows: TermRoom[], f: RoomFilter, query: string): TermRoom[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (f !== "guessed" || r.capacityGuessed || r.typeGuessed) && has([r.id, r.building, r.type], q));
}

export const overLoad = (i: TermInstructor) => i.credits > i.maxLoad;

/** Where an instructor stands against their maximum load: full, room for more credits, or over. */
export type LoadStatus = "full" | "room" | "over";
export const loadStatus = (i: TermInstructor): LoadStatus => (i.credits > i.maxLoad ? "over" : i.credits === i.maxLoad ? "full" : "room");
export const loadText = (i: TermInstructor) => {
  const s = loadStatus(i);
  return s === "full" ? "Full load" : s === "over" ? `Over by ${i.credits - i.maxLoad} cr` : `${i.maxLoad - i.credits} cr free`;
};

export function filterInstructors(rows: TermInstructor[], f: InstructorFilter, query: string): TermInstructor[] {
  const q = query.trim().toLowerCase();
  return rows.filter((i) => (f !== "over" || overLoad(i)) && (f !== "full" || loadStatus(i) === "full") && (f !== "room" || loadStatus(i) === "room") && (f !== "guessed" || i.maxLoadGuessed || i.employmentGuessed || i.availability === "mock")
    && (f !== "no-time" || i.noTime > 0) && has([i.name, i.id], q));
}

/** How many each filter would show, for the chips. */
export const classCounts = (rows: TermClass[]) => ({
  all: rows.filter((c) => c.offered).length, gaps: rows.filter((c) => gaps(c).length).length,
  guessed: rows.filter((c) => c.offered && guessed(c)).length, dropped: rows.filter((c) => !c.offered).length,
});
export const roomCounts = (rows: TermRoom[]) => ({
  all: rows.length, guessed: rows.filter((r) => r.capacityGuessed || r.typeGuessed).length,
});
export const instructorCounts = (rows: TermInstructor[]) => ({
  all: rows.length, full: rows.filter((i) => loadStatus(i) === "full").length, room: rows.filter((i) => loadStatus(i) === "room").length, over: rows.filter(overLoad).length, guessed: rows.filter((i) => i.maxLoadGuessed || i.employmentGuessed || i.availability === "mock").length,
  "no-time": rows.filter((i) => i.noTime > 0).length,
});

export const MODE: Record<string, string> = { IN_PERSON: "In person", ONLINE_LIVE: "Online, live", ONLINE_ASYNC: "Online", ARRANGED: "Flexible schedule", HYBRID: "Hybrid" };
export const ROOM_TYPE: Record<string, string> = {
  lecture: "Lecture", science_lab: "Science lab", computer_lab: "Computer lab", nursing_sim: "Nursing sim", studio: "Studio",
  clinical_site: "Clinical site", off_site: "Off site",
};
export const PART: Record<string, string> = { "0": "Full term", "18": "First 8 weeks", "28": "Second 8 weeks" };

/** The page numbers a pager shows (0-based; null = "…"): always the first and last, and the pages next to the one open. */
export function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const near = new Set([0, pages - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < pages));
  if (page <= 3) [1, 2, 3, 4].forEach((p) => near.add(p));
  if (page >= pages - 4) [pages - 5, pages - 4, pages - 3, pages - 2].forEach((p) => near.add(p));
  const out: (number | null)[] = [];
  let last = -1;
  for (const p of [...near].sort((a, b) => a - b)) { if (p - last > 1) out.push(null); out.push(p); last = p; }
  return out;
}

/* ---------- where each column's data comes from ---------- */

/** Real: from Newman's file. Estimated: our placeholder until Newman sends it. Mock: made up to test with. Missing: nobody has given it. */
export type Source = "real" | "estimated" | "mock" | "missing";
export const SOURCE_LABEL: Record<Source, string> = { real: "Real", estimated: "Estimated", mock: "Mock", missing: "Missing" };
export const SOURCE_HINT: Record<Source, string> = {
  real: "From Newman's file",
  estimated: "Our placeholder until Newman sends the real value",
  mock: "Made up so the scheduler can be tested",
  missing: "Not in the file; someone needs to fill it in",
};

/** One column of a tab and, for one row, where its value comes from (null: the column doesn't apply to that row). */
export type Field<T> = { key: string; label: string; source: (row: T) => Source | null };

export const CLASS_FIELDS: Field<TermClass>[] = [
  { key: "section", label: "Section and title", source: () => "real" },
  { key: "time", label: "Time", source: (c) => (c.days ? "real" : c.needsTime ? "missing" : null) },
  { key: "room", label: "Room", source: (c) => (c.room ? "real" : c.roomType && c.days ? "missing" : null) },
  { key: "instructor", label: "Instructor", source: (c) => (c.instructor ? "real" : "missing") },
  { key: "enrolled", label: "Enrolled", source: (c) => (c.enrolled === null ? "missing" : "real") },
  { key: "seats", label: "Seat limit", source: (c) => (c.seatsGuessed ? "estimated" : "real") },
  { key: "roomType", label: "Room type needed", source: (c) => (!c.roomType ? null : c.roomTypeGuessed ? "estimated" : "real") },
  { key: "labOf", label: "Lab of a lecture", source: (c) => (!c.labOf ? null : c.labOfGuessed ? "estimated" : "real") },
];

export const ROOM_FIELDS: Field<TermRoom>[] = [
  { key: "room", label: "Room and building", source: () => "real" },
  { key: "seats", label: "Seats", source: (r) => (r.capacityGuessed ? "estimated" : "real") },
  { key: "type", label: "Room type", source: (r) => (r.typeGuessed ? "estimated" : "real") },
  { key: "use", label: "Sections and hours", source: () => "real" },
];

export const INSTRUCTOR_FIELDS: Field<TermInstructor>[] = [
  { key: "name", label: "Name and classes", source: () => "real" },
  { key: "load", label: "Maximum load", source: (i) => (i.maxLoadGuessed ? "estimated" : "real") },
  { key: "employment", label: "Full time or adjunct", source: (i) => (i.employmentGuessed ? "estimated" : "real") },
  { key: "availability", label: "Availability", source: (i) => (i.availability === "given" ? "real" : i.availability === "mock" ? "mock" : "missing") },
];

/** For each field, how many rows have each source (only sources that occur). */
export function sourceCounts<T>(rows: T[], fields: Field<T>[]): { field: Field<T>; counts: Partial<Record<Source, number>> }[] {
  return fields.map((field) => {
    const counts: Partial<Record<Source, number>> = {};
    for (const r of rows) { const s = field.source(r); if (s) counts[s] = (counts[s] ?? 0) + 1; }
    return { field, counts };
  });
}

/** The rows whose `field` comes from `source`. */
export function bySource<T>(rows: T[], fields: Field<T>[], pick: { field: string; source: Source } | null): T[] {
  if (!pick) return rows;
  const f = fields.find((x) => x.key === pick.field);
  return f ? rows.filter((r) => f.source(r) === pick.source) : rows;
}

/* ---------- what kind of class: how it's taught, its room type, which part of the term ---------- */

/** How a class is taught, as the Classes tab's chips: on campus, off site, online (live or on their own time), arranged. */
export type How = "campus" | "off_site" | "online" | "arranged";
export const HOW_LABEL: Record<How, string> = { campus: "In person", off_site: "Off site", online: "Online", arranged: "Flexible schedule" };
export function howOf(c: TermClass): How | null {
  if (c.mode === "ONLINE_ASYNC" || c.mode === "ONLINE_LIVE") return "online";
  if (c.mode === "ARRANGED") return "arranged";
  if (c.mode === "IN_PERSON" || c.mode === "HYBRID") return c.roomType === "off_site" ? "off_site" : "campus";
  return null;
}

export type Kind = { how: How | ""; place: string; part: string };   // "" = any; part is the Monday of the start week
export const ANY_KIND: Kind = { how: "", place: "", part: "" };

/** Where a class meets: its room type, or "none" when it needs no room (online, arranged). */
export const placeOf = (c: TermClass) => c.roomType ?? "none";
export const partOf = (c: TermClass) => c.subterm ?? "0";

/* ---------- when a class runs: its dates, and the week it starts ---------- */

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const shortDate = (s: string) => { const d = day(s); return `${MONTH[d.getUTCMonth()]} ${d.getUTCDate()}`; };
/** "Aug 23 – Oct 17": the dates a class runs. */
export const runsText = (c: Pick<TermClass, "firstDate" | "lastDate">) => c.firstDate && c.lastDate ? `${shortDate(c.firstDate)} – ${shortDate(c.lastDate)}` : null;
/** The Monday of the week a class starts (weeks run Monday to Sunday), or "" when the file gives no date. */
export function startWeek(c: Pick<TermClass, "firstDate">): string {
  if (!c.firstDate) return "";
  const d = day(c.firstDate);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
/** "Aug 17 – Aug 23": a start week, Monday to Sunday. */
export function weekText(monday: string): string {
  const end = day(monday); end.setUTCDate(end.getUTCDate() + 6);
  return `${shortDate(monday)} – ${shortDate(iso(end))}`;
}
export const PLACE: Record<string, string> = { ...ROOM_TYPE, none: "No room needed" };
export const partName = (p: string) => PART[p] ?? `Part ${p}`;

export function filterKind(rows: TermClass[], k: Kind): TermClass[] {
  return rows.filter((c) => (!k.how || howOf(c) === k.how) && (!k.place || placeOf(c) === k.place) && (!k.part || startWeek(c) === k.part));
}

/** The chips and dropdown choices, with how many classes each would show (only values that occur). */
export function kindOptions(rows: TermClass[]) {
  const count = (f: (c: TermClass) => string) => {
    const m = new Map<string, number>();
    for (const c of rows) m.set(f(c), (m.get(f(c)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  return {
    how: (Object.keys(HOW_LABEL) as How[]).map((h) => ({ value: h, label: HOW_LABEL[h], n: rows.filter((c) => howOf(c) === h).length })).filter((x) => x.n > 0),
    place: count(placeOf).map(([v, n]) => ({ value: v, label: PLACE[v] ?? v, n })),
    // when classes start, by week (earliest first)
    part: count(startWeek).filter(([v]) => v).sort((a, b) => a[0].localeCompare(b[0])).map(([v, n]) => ({ value: v, label: weekText(v), n })),
  };
}

/** The Rooms tab's chips: one per room type in use, biggest first, with counts. */
export function roomTypeOptions(rows: TermRoom[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.type, (m.get(r.type) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([value, n]) => ({ value, label: ROOM_TYPE[value] ?? value, n }));
}

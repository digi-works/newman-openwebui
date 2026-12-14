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
export type InstructorFilter = "all" | "over" | "guessed" | "no-time";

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

export function filterInstructors(rows: TermInstructor[], f: InstructorFilter, query: string): TermInstructor[] {
  const q = query.trim().toLowerCase();
  return rows.filter((i) => (f !== "over" || overLoad(i)) && (f !== "guessed" || i.maxLoadGuessed || i.employmentGuessed || i.availability === "mock")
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
  all: rows.length, over: rows.filter(overLoad).length, guessed: rows.filter((i) => i.maxLoadGuessed || i.employmentGuessed || i.availability === "mock").length,
  "no-time": rows.filter((i) => i.noTime > 0).length,
});

export const MODE: Record<string, string> = { IN_PERSON: "In person", ONLINE_LIVE: "Online, live", ONLINE_ASYNC: "Online", ARRANGED: "Arranged", HYBRID: "Hybrid" };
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

import { campusTime } from "./campus-time";
import type { Run } from "./course-scheduling";

/** When a timetable was made, as the campus clock shows it: "Dec 4, 3:58 PM". */
export const madeWhen = (iso: string) => campusTime(iso, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Who made it, short: "aakashj@digiworks.ai" -> "aakashj" (the full address is shown on hover). */
export const madeBy = (by: string | null) => (by && by.includes("@") ? by.split("@")[0] : by);

/** Whether a timetable matches the picker's search: its name, who made it, or when. */
export function matchesRun(r: Run, q: string) {
  const s = q.trim().toLowerCase();
  return !s || [r.label, r.createdBy ?? "", madeWhen(r.createdAt)].some((t) => t.toLowerCase().includes(s));
}

/** The picker's two groups: the university's original timetables first, then the drafts newest first. */
export function groupRuns(runs: Run[], q = "") {
  const hits = runs.filter((r) => matchesRun(r, q));
  return { originals: hits.filter((r) => r.original), drafts: hits.filter((r) => !r.original).sort((a, b) => b.id - a.id) };
}

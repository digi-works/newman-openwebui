import { campusTime } from "./campus-time";
import type { Run } from "./course-scheduling";
import { whoDid } from "./scheduling-activity";

/** When a timetable was made, as the campus clock shows it: "Dec 4, 3:58 PM". */
export const madeWhen = (iso: string) => campusTime(iso, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Who made it, short: "aakashj@digiworks.ai" -> "aakashj" (the full address is shown on hover). */
/** Who made a timetable, short: a person by the name before @, the import and the automatic drafts as History words them. */
export const madeBy = (by: string | null) => (!by ? null : by.includes("@") ? by.split("@")[0] : whoDid(by));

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

/** The newest draft of each term (by the order they were saved), to tag as Latest. Originals are never "latest". */
export function latestDrafts(runs: Run[]): Set<number> {
  const best = new Map<string, number>();
  for (const r of runs) if (!r.original && r.id > (best.get(r.term) ?? 0)) best.set(r.term, r.id);
  return new Set(best.values());
}

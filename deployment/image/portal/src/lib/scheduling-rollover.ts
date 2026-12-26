/**
 * Plan next term (a rollover): the dialog's defaults. Pure, no database.
 * The term to plan is the first one after the term shown that has no timetable yet. The timetable to start from is the same season a year
 * earlier (Fall 2026 for Fall 2027) when there is one, otherwise the latest term before it; within that term, its newest draft, or its
 * original when it has no draft.
 */
import type { Run, Semester } from "./course-scheduling";

/** Terms that can be planned: no timetable yet, with a start date, after the first term that has one (never backwards). Earliest first. */
export function plannable(sems: Semester[]) {
  const first = sems.filter((s) => (s.imported || s.drafts > 0) && s.start).map((s) => s.start!).sort()[0];
  return sems.filter((s) => !s.imported && s.drafts === 0 && s.start && (!first || s.start > first)).sort((a, b) => a.start!.localeCompare(b.start!));
}

export function defaultTarget(sems: Semester[], current?: string): string | null {
  const open = plannable(sems);
  if (!open.length) return null;
  const from = sems.find((s) => s.id === current)?.start;
  if (current && open.some((s) => s.id === current)) return current;
  return (from && open.find((s) => s.start! > from)?.id) || open[0].id;
}

/** The timetable to start from for a term: see the module note. */
export function defaultSource(runs: Run[], target: string): number | null {
  const before = runs.filter((r) => r.term < target || termOrder(r.term) < termOrder(target));
  if (!before.length) return null;
  const sameSeason = `${Number(target.slice(0, 4)) - 1}${target.slice(4)}`;
  const terms = [...new Set(before.map((r) => r.term))].sort((a, b) => termOrder(b) - termOrder(a));
  const term = terms.includes(sameSeason) ? sameSeason : terms[0];
  const inTerm = runs.filter((r) => r.term === term);
  const drafts = inTerm.filter((r) => !r.original).sort((a, b) => b.id - a.id);
  return (drafts[0] ?? inTerm.sort((a, b) => b.id - a.id)[0]).id;
}

/** Terms in calendar order: Spring, Summer, then Fall of a year. */
const termOrder = (t: string) => Number(t.slice(0, 4)) * 10 + ({ SP: 1, SU: 2, FA: 3 }[t.slice(4)] ?? 0);

/** "52 weeks later" for the dates line. */
export const shiftText = (days: number) => {
  const w = Math.round(days / 7);
  return `${w} week${w === 1 ? "" : "s"} later, same weekdays`;
};

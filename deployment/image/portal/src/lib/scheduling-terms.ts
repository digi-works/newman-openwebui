/**
 * Which term is running now and which one is being planned (NU-89, NU-95). Pure: no database, no clock of its own.
 * Active: the term whose dates include today; between terms (a break), the latest one that has started.
 * Planning: the first term that starts after the active one.
 */
import type { Run, Semester } from "./course-scheduling";

export type TermRoles = { active: string | null; planning: string | null };

export function termRoles(semesters: Pick<Semester, "id" | "start" | "end">[], today: string): TermRoles {
  const dated = semesters.filter((s): s is typeof s & { start: string } => !!s.start).sort((a, b) => a.start.localeCompare(b.start));
  const running = dated.find((s) => s.start <= today && (!s.end || today <= s.end));
  const active = running ?? [...dated].reverse().find((s) => s.start <= today) ?? null;
  const planning = active ? dated.find((s) => s.start > active.start) ?? null : dated.find((s) => s.start > today) ?? null;
  return { active: active?.id ?? null, planning: planning?.id ?? null };
}

/** The bracketed label the term picker shows after a term's name, if any. */
export function roleLabel(id: string, roles: TermRoles): string | null {
  return id === roles.active ? "[Current Active Term]" : id === roles.planning ? "[Current Planning Term]" : null;
}

/**
 * The term a page opens on when none is asked for (NU-95): the planning term if it has a timetable, else the active one, else none
 * (the page then falls back to the newest term with a timetable).
 */
export function defaultTerm(semesters: Pick<Semester, "id" | "start" | "end" | "imported">[], today: string): string | undefined {
  const { active, planning } = termRoles(semesters, today);
  const has = (id: string | null) => !!id && semesters.some((s) => s.id === id && s.imported);
  return has(planning) ? planning! : has(active) ? active! : undefined;
}

/**
 * The timetable the Timetable page opens on for a term (NU-118): the draft marked final (Approved) on the Dashboard, else the most
 * recently approved one; if none is approved, the term's starting point (its Original Rollover, or Newman's original); if there is
 * neither, the newest timetable.
 */
export function defaultRun<R extends Pick<Run, "id" | "term" | "original" | "approvedAt">>(runs: R[], term: string, finalId?: number | null): R | undefined {
  const inTerm = runs.filter((r) => r.term === term);
  const marked = finalId ? inTerm.find((r) => r.id === finalId) : undefined;
  if (marked) return marked;
  const approved = inTerm.filter((r) => !r.original && r.approvedAt).sort((a, b) => b.approvedAt!.localeCompare(a.approvedAt!))[0];
  const start = inTerm.filter((r) => r.original).sort((a, b) => a.id - b.id)[0];
  return approved ?? start ?? [...inTerm].sort((a, b) => b.id - a.id)[0];
}

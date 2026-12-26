/**
 * Term data: for each fact the scheduler relies on, how much is real (from Newman's file or given by people), how much is our estimate,
 * and how much is missing. Pure (no database). "Confirmed" is the average real share across the facts, so one number says how far
 * the timetable can be trusted on Newman's own data.
 */
import type { TermSummary } from "./course-scheduling";

export type Fact = { key: string; label: string; total: number; real: number; guessed: number; missing: number; note: string };

const fact = (key: string, label: string, total: number, guessed: number, missing: number, note: string): Fact =>
  ({ key, label, total, guessed: Math.min(guessed, total), missing: Math.min(missing, total), real: Math.max(0, total - guessed - missing), note });

export function termFacts(t: Pick<TermSummary, "sections" | "missing" | "rooms" | "instructors" | "guessed">): Fact[] {
  const s = t.sections, ins = t.instructors;
  return [
    fact("instructor", "Instructor on each class", s.offered, 0, t.missing.instructor, "From the file; Staff TBD counts as missing"),
    fact("time", "Time for in-person classes", s.inPerson, 0, t.missing.time, "From the file"),
    fact("room", "Room for in-person classes", s.inPerson, 0, t.missing.room, "From the file"),
    fact("roomSize", "Room sizes and types", t.rooms.used, t.rooms.guessed, 0, "Estimated from the classes held there"),
    fact("seats", "Seat limit on each class", s.offered, t.guessed.seatCaps, 0, "Estimated: enrolment rounded up"),
    fact("load", "Instructor teaching loads", ins.teaching, ins.guessedLoad, 0, "Estimated: 12 credits full time, 6 adjunct"),
    fact("availability", "Instructor availability", ins.teaching, ins.availabilityMock, ins.teaching - ins.availabilityGiven - ins.availabilityMock,
      ins.availabilityGiven ? `${ins.availabilityGiven} given by instructors` : "None given by instructors yet"),
  ];
}

/** Share of the term's facts that are real, 0-100 (each fact counts the same). */
export function confirmed(facts: Fact[]): number {
  const useful = facts.filter((f) => f.total > 0);
  return useful.length ? Math.round((useful.reduce((a, f) => a + f.real / f.total, 0) / useful.length) * 100) : 0;
}

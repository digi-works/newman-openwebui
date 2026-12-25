/**
 * Timetable health, 0-100: one score from four plain parameters, so any draft can be compared with the original at a glance.
 * Pure (no database). The parameters and their weights are fixed here so the score means the same thing on every page.
 *
 *   Clashes        40%  a room booked twice or an instructor in two places. Each one costs 10 points; 10 or more scores 0.
 *   Complete       25%  share of classes with nothing missing (no instructor, room or time, or the solver couldn't place it).
 *   Students       20%  share of classes with no student-group overlap. These rest on guessed groups until Newman sends real ones.
 *   Wishes         15%  share of classes whose wishes are met (for example, evening classes kept in the evening).
 */
import { category, type Finding } from "./scheduling-issues";

/** Different classes each parameter touches in one timetable. */
export type Affected = { clash: number; missing: number; students: number; wishes: number };

/** Which parameter a finding counts against, if any (Newman practices and other notes count against none). */
export function healthKey(f: Pick<Finding, "rule" | "severity" | "basis">): keyof Affected | null {
  if (f.rule === "GROUP_OVERLAP") return "students";
  if (f.severity === "soft") return "wishes";
  const c = category(f);
  return c === "clash" || c === "missing" ? c : null;
}

export type HealthPart = { key: string; label: string; weight: number; score: number; detail: string };
export type Health = { score: number; grade: "Healthy" | "Needs work" | "Poor"; parts: HealthPart[] };

type RunLike = { clashes: number; affected: Affected };

const share = (affected: number, of: number) => (of > 0 ? Math.max(0, Math.round((1 - affected / of) * 100)) : 100);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function health(r: RunLike, classes: number): Health {
  const parts: HealthPart[] = [
    { key: "clash", label: "No clashes", weight: 40, score: Math.max(0, 100 - 10 * r.clashes),
      detail: r.clashes ? `${plural(r.clashes, "clash", "clashes")} left` : "No room or instructor clashes" },
    { key: "missing", label: "Complete", weight: 25, score: share(r.affected.missing, classes),
      detail: r.affected.missing ? `${plural(r.affected.missing, "class", "classes")} missing an instructor, room or time` : "Every class has what it needs" },
    { key: "students", label: "Students can attend", weight: 20, score: share(r.affected.students, classes),
      detail: r.affected.students ? `${plural(r.affected.students, "class", "classes")} overlap for a student group (groups are guessed)` : "No student-group overlaps" },
    { key: "wishes", label: "Wishes met", weight: 15, score: share(r.affected.wishes, classes),
      detail: r.affected.wishes ? `${plural(r.affected.wishes, "class", "classes")} not where they'd like to be` : "All wishes met" },
  ];
  const score = Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0) / 100);
  return { score, grade: score >= 85 ? "Healthy" : score >= 60 ? "Needs work" : "Poor", parts };
}

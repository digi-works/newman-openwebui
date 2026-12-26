/**
 * Course scheduling history: who did what, from the timetables themselves (course_scheduling.schedule_runs). Every import, generated
 * draft, hand edit and approval is one event. Pure, no database.
 */
import { runLabels, termName } from "./timetable-export";
import { withDayNames } from "./timetable";
import { sectionName } from "./scheduling-issues";

export type RunRow = {
  id: number; term: string; kind: string; createdAt: string; createdBy: string | null;
  approvedAt: string | null; approvedBy: string | null; settings: Record<string, unknown> | null;
};
export type ActivityKind = "import" | "rollover" | "generate" | "edit" | "approve";
export type Activity = {
  key: string; kind: ActivityKind; at: string; who: string; term: string;
  title: string;        // "Generated Fixed draft 1"
  detail: string;       // "From Newman's original (Fall 2026)"
  runId: number;
};

/** Who, in words: people by their address, the import and the automatic solver by what they are. */
export function whoDid(by: string | null): string {
  if (!by || by === "real/load_real.py" || by === "the university (as run)") return "Course scheduler team";
  if (by === "scheduler.solve") return "Course scheduler (automatic)";
  return by;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Every event, newest first. */
export function activity(rows: RunRow[]): Activity[] {
  const names = runLabels(rows.map((r) => ({ id: r.id, term: r.term, kind: r.kind })));
  const name = (id: unknown) => (typeof id === "number" && names.get(id)?.label) || null;
  const out: Activity[] = [];
  for (const r of rows) {
    const label = names.get(r.id)?.label ?? `Timetable ${r.id}`;
    const s = r.settings ?? {};
    const from = name(s.from_run);
    if (r.kind === "actual-timetable") {
      const file = typeof s.source_file === "string" ? s.source_file : null;
      out.push({ key: `${r.id}-made`, kind: "import", at: r.createdAt, who: whoDid(r.createdBy), term: r.term, runId: r.id,
        title: `Imported ${label}`, detail: file ? `From the file ${file}` : "From Newman's timetable file" });
    } else if (r.kind === "rollover") {
      const fromTerm = typeof s.from_term === "string" ? termName(s.from_term) : "an earlier term";
      const source = name(s.rolled_from_run);
      out.push({ key: `${r.id}-made`, kind: "rollover", at: r.createdAt, who: whoDid(r.createdBy), term: r.term, runId: r.id,
        title: `Rolled ${fromTerm} over into ${termName(r.term)}`,
        detail: source ? `Starting from ${source}; dates moved to the new term` : "Dates moved to the new term" });
    } else if (r.kind === "edit") {
      const n = Array.isArray(s.changes) ? s.changes.length : 0;
      const reason = typeof s.reason === "string" && s.reason.trim() ? withDayNames(s.reason.replace(/\b\d{4}[A-Z]{2}-[A-Z]+\d+-\w+\b/g, sectionName)) : null;
      out.push({ key: `${r.id}-made`, kind: "edit", at: r.createdAt, who: whoDid(r.createdBy), term: r.term, runId: r.id,
        title: `Made ${label} by hand`,
        detail: [reason, [from && `from ${from}`, n && plural(n, "change")].filter(Boolean).join(" · ")].filter(Boolean).join(" — ") });
    } else {
      out.push({ key: `${r.id}-made`, kind: "generate", at: r.createdAt, who: whoDid(r.createdBy), term: r.term, runId: r.id,
        title: `Generated ${label}`, detail: from ? `Fixed by the scheduler, starting from ${from}` : "Made by the scheduler" });
    }
    if (r.approvedAt && r.kind !== "actual-timetable") {
      out.push({ key: `${r.id}-approved`, kind: "approve", at: r.approvedAt, who: whoDid(r.approvedBy), term: r.term, runId: r.id,
        title: `Approved ${label}`, detail: "Marked as the timetable to use" });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.runId - a.runId);
}

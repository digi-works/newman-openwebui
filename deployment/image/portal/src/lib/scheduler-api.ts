/**
 * The course scheduler service (course-scheduler/service/app.py): runs the solver and the checker. It sits next to the portal on a
 * private network; SCHEDULER_URL is its address and SCHEDULER_API_KEY the shared key it checks. Server side only.
 */
import type { Change } from "./scheduling-fix";

export const schedulerApiEnabled = () => !!process.env.SCHEDULER_URL && !!process.env.SCHEDULER_API_KEY;

export class SchedulerError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export type Summary = { hard: number; real_clashes: number; gaps: number; guessed: number; soft: number; notes: number };
export type Draft = {
  run_id: number; status: string; seconds: number; placed: number; unplaced: { section_id: string; reason: string }[];
  moved_time: string[]; moved_room: string[]; summary: Summary;
};

async function call<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  return send<T>(path, JSON.stringify(body), "application/json", timeoutMs);
}

async function send<T>(path: string, body: string | Uint8Array, type: string, timeoutMs: number): Promise<T> {
  if (!schedulerApiEnabled()) throw new SchedulerError("The scheduler service isn't connected.", 503);
  const res = await fetch(new URL(path, process.env.SCHEDULER_URL).toString(), {
    method: "POST", headers: { "Content-Type": type, "X-Scheduler-Key": process.env.SCHEDULER_API_KEY! },
    body: body as BodyInit, signal: AbortSignal.timeout(timeoutMs), cache: "no-store",
  }).catch((e: Error) => { throw new SchedulerError(e.name === "TimeoutError" ? "The scheduler took too long." : "The scheduler service can't be reached.", 502); });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (out as { detail?: unknown }).detail;
    throw new SchedulerError(typeof d === "string" ? d : (d as { message?: string })?.message ?? "The scheduler couldn't do that.", res.status);
  }
  return out as T;
}

/** Builds a draft from a timetable; the timetable it starts from is never changed. Takes up to about a minute. */
export const generateDraft = (fromRun: number, by: string) => call<Draft>("/solve", { from_run: fromRun, time_limit: 60, by }, 150_000);

export type Problem = { rule: string; severity: string; basis: string; sections: string[]; detail: string };
export type Tried = { ok: boolean; added: Problem[]; removed: Problem[] };
export type Applied = { run_id: number; removed: Problem[]; summary: Summary };

/** What a change would do to a timetable, checked against the whole timetable now. Saves nothing. */
export const tryChange = (runId: number, changes: Change[]) => call<Tried>(`/runs/${runId}/try`, { changes }, 60_000);

/** Saves the timetable with the change as a new draft; the scheduler refuses (409) if the change would add a hard problem. */
export const applyChange = (runId: number, changes: Change[], reason: string, by: string) =>
  call<Applied>(`/runs/${runId}/apply`, { changes, reason, by }, 120_000);

/** Planning the next term (service /rollover): one timetable carried into a term that has none yet. */
export type RolloverPlan = { keep: boolean; student_clashes: boolean; preferences: boolean; low_enrolment: number };
export type RolloverPreview = {
  term: string; term_name: string; from_run: number; from_term: string; shift_days: number; sections: number; timed: number; rooms: number;
  instructors: number; staff_tbd: number; first_day: string | null;
  low_enrolment: { section_id: string; enrolled: number }[]; full: { section_id: string; enrolled: number; room_id: string; capacity: number }[];
};
export type RolledOver = RolloverPreview & {
  start_run: number; draft_run: number | null; solver: string; summary?: Summary; moved_time?: number; moved_room?: number; unplaced?: number;
};
/** With preview, says what would happen and saves nothing; otherwise saves the new term's starting timetable and a first draft (about a minute). */
export function rollover(fromRun: number, term: string, plan: RolloverPlan, by: string, preview: true): Promise<RolloverPreview>;
export function rollover(fromRun: number, term: string, plan: RolloverPlan, by: string, preview: false): Promise<RolledOver>;
export function rollover(fromRun: number, term: string, plan: RolloverPlan, by: string, preview: boolean) {
  return call("/rollover", { from_run: fromRun, term, ...plan, time_limit: 60, by, dry_run: preview }, preview ? 90_000 : 170_000);
}

/** What importing a term file would change, compared with the latest original timetable of its term. */
export type ImportPreview = {
  term: string; file: string; sections: number; timed: number; rooms: number; instructors: number; staff_tbd: number; notes: string[];
  loaded: boolean; timetables: number; added: string[]; removed: string[]; same: number;
  changed: { section_id: string; what: ("time" | "room" | "instructor")[]; before: (string | null)[]; after: (string | null)[] }[];
  new_rooms: string[]; new_instructors: string[];
};
export type Imported = { run_id: number; term: string; sections: number; summary: Summary & { removed_sections: number } };

/**
 * The university's section list for one term (.xlsx). With preview, says what it would change and saves nothing; otherwise saves it as a new
 * original timetable of its term, checked, beside every timetable already there. Importing takes about half a minute.
 */
export function importTerm(file: Uint8Array, name: string, by: string, preview: true): Promise<ImportPreview>;
export function importTerm(file: Uint8Array, name: string, by: string, preview: false): Promise<Imported>;
export function importTerm(file: Uint8Array, name: string, by: string, preview: boolean) {
  const q = new URLSearchParams({ name, by, dry_run: String(preview) });
  return send(`/import?${q}`, file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", preview ? 90_000 : 170_000);
}

async function get<T>(path: string, timeoutMs: number): Promise<T> {
  if (!schedulerApiEnabled()) throw new SchedulerError("The scheduler service isn't connected.", 503);
  const res = await fetch(new URL(path, process.env.SCHEDULER_URL).toString(), {
    headers: { "X-Scheduler-Key": process.env.SCHEDULER_API_KEY! }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store",
  }).catch((e: Error) => { throw new SchedulerError(e.name === "TimeoutError" ? "The scheduler took too long." : "The scheduler service can't be reached.", 502); });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (out as { detail?: unknown }).detail;
    throw new SchedulerError(typeof d === "string" ? d : "The scheduler couldn't do that.", res.status);
  }
  return out as T;
}

/** Moving one class by hand (screen 7): the times and rooms that make sense for it, and which are busy. Saves nothing. */
export type MoveOptions =
  | { movable: false; why: string }
  | {
      movable: true; section_id: string; members: string[]; slot_id: string | null; room_id: string | null; faculty_id: string | null;
      room_type: string | null; seats: number; campus_members: string[];
      member_rows: { section_id: string; room_id: string | null; faculty_id: string | null }[];
      times: { slot_id: string; label: string; current: boolean; instructor_busy_with: string[] }[];
      rooms: { room_id: string; capacity: number; capacity_guessed: boolean; fits: boolean; current: boolean; busy_at: string[]; busy_with?: Record<string, string[]> }[];
    };
export const moveOptions = (runId: number, sectionId: string) =>
  get<MoveOptions>(`/runs/${runId}/sections/${encodeURIComponent(sectionId)}/options`, 60_000);

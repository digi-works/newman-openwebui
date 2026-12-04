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

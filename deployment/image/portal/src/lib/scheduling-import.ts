/**
 * Course scheduling, Import: pure helpers for the preview the Import dialog shows (no database, no network).
 */
import { sectionName } from "./scheduling-issues";
import { termName } from "./timetable-export";
import { time12 } from "./timetable";

type Preview = {
  term: string; sections: number; timed: number; rooms: number; instructors: number; loaded: boolean;
  added: string[]; removed: string[]; same: number;
  changed: { section_id: string; what: string[]; before: (string | null)[]; after: (string | null)[] }[];
  new_rooms: string[]; new_instructors: string[];
};

/** "TR-0925-1040" -> "TR 9:25am to 10:40am"; ids of another shape are shown as they are. */
export function slotText(id: string | null): string {
  if (!id) return "none";
  const m = /^([MTWRFSU]+)-(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(id);
  return m ? `${m[1]} ${time12(`${m[2]}:${m[3]}`)} to ${time12(`${m[4]}:${m[5]}`)}` : id;
}

/** "time TR 9:25am to 10:40am → TR 7:00am to 7:50am; room DEMAT-D242 → DEMAT-D110" */
export function changeText(c: Preview["changed"][number]): string {
  const at = { time: 0, room: 1, instructor: 2 } as const;
  return c.what.map((w) => {
    const i = at[w as keyof typeof at];
    const show = (v: string | null) => (i === 0 ? slotText(v) : v ?? "none");
    return `${w} ${show(c.before[i])} → ${show(c.after[i])}`;
  }).join("; ");
}

/** The headline of the preview, in plain words. */
export function previewHeadline(p: Preview): string {
  const term = termName(p.term);
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const what = `${term}: ${n(p.sections, "section")} (${p.timed} at a set time), ${n(p.instructors, "instructor")}, ${n(p.rooms, "room")}.`;
  if (!p.loaded) return `${what} Nothing is loaded for ${term} yet, so this adds the term.`;
  if (!hasChanges(p)) return `${what} It is the same as the latest original of ${term}: nothing changed.`;
  const parts = [p.added.length && `${p.added.length} new`, p.changed.length && `${p.changed.length} changed`,
    p.removed.length && `${p.removed.length} no longer in the file`].filter(Boolean);
  return `${what} Compared with the latest original: ${parts.join(", ")}, ${p.same} the same.`;
}

export const hasChanges = (p: Preview) => !p.loaded || p.added.length + p.removed.length + p.changed.length > 0;

/** Section ids in plain names, at most `max`, with "and N more". */
export function someSections(ids: string[], max = 8): string {
  const shown = ids.slice(0, max).map(sectionName).join(", ");
  return ids.length > max ? `${shown} and ${ids.length - max} more` : shown;
}

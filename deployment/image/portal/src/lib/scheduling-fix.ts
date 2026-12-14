/**
 * Course scheduling, applying a suggested fix: pure helpers (no database, no network), shared by the fix route and the Issues page.
 */
import { ruleTitle, sectionName } from "./scheduling-issues";

export type Change = { section_id: string; slot_id: string | null; room_id: string | null; faculty_id: string | null };
type Problem = { rule: string; sections: string[] };

const MAX_CHANGES = 10;
const ID = /^[\w.:\- ]{1,80}$/;
const field = (v: unknown) => (v === null || v === undefined ? null : typeof v === "string" && ID.test(v) ? v : undefined);

/** The changes sent by the page, checked: 1 to 10 sections, each with a section id and a time, room and instructor id (or none). Null if anything is off. */
export function parseChanges(raw: unknown): Change[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CHANGES) return null;
  const out: Change[] = [];
  for (const c of raw) {
    if (!c || typeof c !== "object") return null;
    const o = c as Record<string, unknown>;
    const section_id = field(o.section_id), slot_id = field(o.slot_id), room_id = field(o.room_id), faculty_id = field(o.faculty_id);
    if (!section_id || slot_id === undefined || room_id === undefined || faculty_id === undefined) return null;
    out.push({ section_id, slot_id, room_id, faculty_id });
  }
  return new Set(out.map((c) => c.section_id)).size === out.length ? out : null;
}

/** "Room double-booked (BIOL 1013 A, CHEM 1114 B)" */
export const problemText = (p: Problem) => `${ruleTitle(p.rule)} (${p.sections.map(sectionName).join(", ")})`;

/** One plain sentence for what trying a fix found. */
export function triedText(t: { ok: boolean; added: Problem[]; removed: Problem[] }): string {
  const fixed = t.removed.length === 1 ? "1 problem" : `${t.removed.length} problems`;
  if (!t.ok) return `Not safe any more: it would add ${t.added.map(problemText).join("; ")}. The timetable may have changed since this fix was suggested.`;
  return t.removed.length ? `Checked just now: it fixes ${fixed} and adds none.` : "Checked just now: it adds no problems, but no longer fixes this one.";
}

/**
 * Course scheduling, applying a suggested fix: pure helpers (no database, no network), shared by the fix route and the Issues page.
 */
import { ruleTitle, sectionName } from "./scheduling-issues";

export type Change = { section_id: string; slot_id: string | null; room_id: string | null; faculty_id: string | null };
type Problem = { rule: string; sections: string[] };

const MAX_CHANGES = 30;   // enough for every picked fix of a timetable, published together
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

/**
 * Moving a class by hand: the changes that put it at a new time and room. Sections taught together move as one: every one of them takes the
 * new time, the ones on campus also the new room, and each keeps its instructor (and a partner site keeps its own room).
 */
export function moveChanges(
  o: { member_rows: { section_id: string; room_id: string | null; faculty_id: string | null }[]; campus_members: string[] },
  slotId: string, roomId: string | null,
): Change[] {
  const campus = new Set(o.campus_members);
  return o.member_rows.map((m) => ({ section_id: m.section_id, slot_id: slotId, room_id: campus.has(m.section_id) ? roomId : m.room_id, faculty_id: m.faculty_id }));
}

/**
 * Several picked fixes as one set of changes, to check together or publish as one draft. Each class may be moved once:
 * `clash` names the first class two picks both move (then nothing is combined).
 */
export function combine(picks: { text: string; changes: Change[] }[]): { changes: Change[]; reason: string; clash: string | null } {
  const seen = new Map<string, string>();
  for (const p of picks) for (const c of p.changes) {
    if (seen.has(c.section_id)) return { changes: [], reason: "", clash: c.section_id };
    seen.set(c.section_id, p.text);
  }
  const changes = picks.flatMap((p) => p.changes);
  const reason = picks.length === 1 ? picks[0].text : `${picks.length} fixes: ${picks.map((p) => p.text.replace(/[.]$/, "")).join("; ")}`;
  return { changes, reason: reason.slice(0, 300), clash: null };
}

/** The class in a problem with the most students (it should keep its place), or null when there's no single biggest one. */
export function priorityClass(ids: string[], enrolled: (id: string) => number | null | undefined): string | null {
  if (ids.length < 2) return null;
  const n = ids.map((id) => ({ id, e: enrolled(id) ?? 0 })).sort((a, b) => b.e - a.e);
  return n[0].e > n[1].e ? n[0].id : null;
}


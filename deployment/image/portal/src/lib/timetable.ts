/**
 * Course scheduling, Timetable page: pure helpers (no database). One row per section in a timetable; the page filters them by room,
 * instructor, subject or student group and lays them out on a week.
 */

export type Meeting = {
  id: string;            // section id, e.g. 2026FA-ACCT2113-B
  course: string;        // ACCT2113
  title: string;
  days: string | null;   // MTWRF..., null = no set time
  start: string | null;  // "09:25"
  end: string | null;
  room: string | null;
  roomType: string | null;
  building?: string | null;
  meetings?: { days: string; start: string; end: string }[] | null;   // when the days meet at different times, each one (from the file)      // the room's building, by name
  roomCap?: number | null;       // seats in the room
  roomCapGuessed?: boolean;      // the room's size is a guess until Newman sends real sizes
  instructor: string | null;
  enrolled: number | null;
  seats: number;
  mode: string;          // IN_PERSON, ONLINE_LIVE, ONLINE_ASYNC, ARRANGED
  needsTime: boolean;    // meets at a set time (false: online on its own time, arranged)
  half: "first" | "second" | null;   // first or second 8 weeks; null = the whole term
  together: string | null;           // combine group: taught together as one class
  reason: string | null;             // what the solver did with it, in a draft
  why?: string | null;               // the reason as stored, plain ones too ("Kept as run."), for the details panel
  problems: { rule: string; basis: string }[];   // hard findings on this section
  firstDate?: string | null;   // YYYY-MM-DD the section first meets (for calendar exports)
  lastDate?: string | null;    // YYYY-MM-DD it last meets
};

export type View = "room" | "instructor" | "subject" | "group";

export const DAYS = ["M", "T", "W", "R", "F", "S", "U"] as const;
export const DAY_NAME: Record<string, string> = { M: "Mon", T: "Tue", W: "Wed", R: "Thu", F: "Fri", S: "Sat", U: "Sun" };

export const subjectOf = (course: string) => /^[A-Z]+/.exec(course)?.[0] ?? course;

export const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** The choices for a view, with how many sections each has, busiest first then by name. */
export function options(rows: Meeting[], view: View, groups: Record<string, { label: string; courses: string[] }>) {
  const count = new Map<string, number>();
  const add = (k: string | null) => { if (k) count.set(k, (count.get(k) ?? 0) + 1); };
  if (view === "group") {
    for (const [id, g] of Object.entries(groups)) count.set(id, rows.filter((r) => g.courses.includes(r.course)).length);
  } else {
    for (const r of rows) add(view === "room" ? r.room : view === "instructor" ? r.instructor : subjectOf(r.course));
  }
  const label = (k: string) => (view === "group" ? groups[k]?.label ?? k : k);
  // a room says how big it is: "DEMAT-D242 · 30 seats (est.)"
  const size = new Map<string, string>();
  if (view === "room") for (const r of rows) if (r.room && r.roomCap && !size.has(r.room)) size.set(r.room, `${r.roomCap} seats${r.roomCapGuessed ? " (est.)" : ""}`);
  return [...count.entries()].filter(([, n]) => n > 0).map(([value, n]) => ({ value, label: label(value), count: n, detail: size.get(value) ?? null }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The sections a choice shows. */
export function pick(rows: Meeting[], view: View, key: string, groups: Record<string, { label: string; courses: string[] }>) {
  if (view === "group") return rows.filter((r) => groups[key]?.courses.includes(r.course));
  return rows.filter((r) => (view === "room" ? r.room : view === "instructor" ? r.instructor : subjectOf(r.course)) === key);
}

export type Block = { key: string; members: Meeting[]; day: string; start: number; end: number; lane: number; lanes: number };

/**
 * Lays the sections out on the week. Sections taught together at the same time become one block. Blocks that overlap on a day
 * sit side by side (lanes), so nothing hides another.
 */
export function layout(rows: Meeting[]): Block[] {
  const blocks = new Map<string, Block>();
  for (const r of rows) {
    if (!r.days || !r.start || !r.end) continue;
    // a class whose days meet at different times is placed at each day's own time (NU-123), not at the first one on every day
    const pats = r.meetings?.length ? r.meetings : [{ days: r.days, start: r.start, end: r.end }];
    for (const p of pats) {
      for (const day of p.days) {
        if (!(DAYS as readonly string[]).includes(day)) continue;
        const key = `${day}|${r.together && `${r.together}|${p.start}|${r.instructor}` || r.id}`;
        const b = blocks.get(key);
        if (b) b.members.push(r);
        else blocks.set(key, { key, members: [r], day, start: minutes(p.start), end: minutes(p.end), lane: 0, lanes: 1 });
      }
    }
  }
  const out: Block[] = [];
  for (const day of DAYS) {
    const list = [...blocks.values()].filter((b) => b.day === day).sort((a, b) => a.start - b.start || a.end - b.end || a.key.localeCompare(b.key));
    // clusters of blocks that overlap one another share the width
    let cluster: Block[] = [], laneEnds: number[] = [], clusterEnd = -1;
    const close = () => { for (const b of cluster) b.lanes = laneEnds.length; out.push(...cluster); cluster = []; laneEnds = []; };
    for (const b of list) {
      if (b.start >= clusterEnd && cluster.length) close();
      let lane = laneEnds.findIndex((e) => e <= b.start);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(b.end); } else laneEnds[lane] = b.end;
      b.lane = lane; cluster.push(b); clusterEnd = Math.max(clusterEnd, b.end);
    }
    if (cluster.length) close();
  }
  return out;
}

/** The hours the grid shows: 7 am to 10 pm at least (Newman has early clinicals and evening classes, NU-120), widened to fit every block. */
export const DAY_FROM = 7 * 60, DAY_TO = 22 * 60;
export function hours(blocks: Block[]): [number, number] {
  const lo = Math.min(DAY_FROM, ...blocks.map((b) => b.start));
  const hi = Math.max(DAY_TO, ...blocks.map((b) => b.end));
  return [Math.floor(lo / 60) * 60, Math.ceil(hi / 60) * 60];
}

const GAPS = new Set(["NOT_PLACED", "MISSING_FACULTY", "MISSING_ROOM", "MISSING_SLOT"]);

/** A real clash on this section: a hard finding on real data that isn't just missing information. */
export const hasClash = (m: Meeting) => m.problems.some((p) => p.basis === "real" && !GAPS.has(p.rule));

export const time12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
};

/** Day letters as three-letter names: "MWF" -> "Mon Wed Fri", "MTWRF" -> "Mon–Fri", "R" -> "Thu". */
export function dayNames(days: string): string {
  const d = days.replace(/\s/g, "");
  if (d === "MTWRF") return "Mon–Fri";
  if (d === "MTWRFSU") return "Every day";
  return d.split("").map((x) => DAY_NAME[x] ?? x).join(" ");
}

/** A sentence with day letters before a time ("to T 1:00 PM-4:00 PM") given day names instead ("to Tue 1:00 PM-4:00 PM"). */
export const withDayNames = (text: string) => text.replace(/\b([MTWRFSU]{1,7}) (?=\d{1,2}:\d{2})/g, (_, d: string) => `${dayNames(d)} `);

/**
 * A class's meetings as the file gives them ("M; T", "08:00; 18:00", "08:50; 21:00"), only when the days meet at different times
 * and the class is still at one of them (a draft that moved it shows just the new time). Otherwise null: one line says it all.
 */
export function sourceMeetings(days: string | null, begins: string | null, ends: string | null, at: string | null, start: string | null, end: string | null) {
  if (!days || !begins || !ends || !days.includes(";")) return null;
  const d = days.split(";").map((x) => x.trim()), b = begins.split(";").map((x) => x.trim().slice(0, 5)), e = ends.split(";").map((x) => x.trim().slice(0, 5));
  if (d.length !== b.length || d.length !== e.length) return null;
  const list = d.map((x, i) => ({ days: x, start: b[i], end: e[i] }));
  if (new Set(list.map((x) => `${x.start}-${x.end}`)).size < 2) return null;
  return list.some((x) => x.days === at && x.start === start && x.end === end) ? list : null;
}

/* ---------- one week at a time (NU-119) ---------- */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const plus = (iso: string, n: number) => { const d = at(iso); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
const mondayOf = (iso: string) => plus(iso, -((at(iso).getUTCDay() + 6) % 7));
const short = (iso: string) => { const d = at(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };

export type Week = { n: number; monday: string; sunday: string; label: string };

/** The term's weeks, Monday to Sunday, from the first class's first day to the last class's last day: "Week 1 · Aug 24 – Aug 30, 2026". */
export function termWeeks(rows: Pick<Meeting, "firstDate" | "lastDate">[]): Week[] {
  const first = rows.map((r) => r.firstDate).filter((x): x is string => !!x).sort()[0];
  const last = rows.map((r) => r.lastDate).filter((x): x is string => !!x).sort().at(-1);
  if (!first || !last) return [];
  const out: Week[] = [];
  for (let m = mondayOf(first), n = 1; m <= last && n <= 60; m = plus(m, 7), n++) {
    const sun = plus(m, 6);
    out.push({ n, monday: m, sunday: sun, label: `Week ${n} · ${short(m)} – ${short(sun)}, ${at(sun).getUTCFullYear()}` });
  }
  return out;
}

/** The date of a day letter in the week of `monday`. */
export const dayDate = (monday: string, day: string) => plus(monday, Math.max(0, DAYS.indexOf(day as (typeof DAYS)[number])));
export const dayLabel = (monday: string, day: string) => short(dayDate(monday, day));

/**
 * The classes that meet in one week, each keeping only the days it really meets that week: a class starting on a Wednesday has no
 * Monday in its first week, and a second 8-week class doesn't appear in the first eight. A class without dates is in every week.
 */
export function inWeek(rows: Meeting[], monday: string): Meeting[] {
  const keep = (r: Meeting, days: string) => days.split("").filter((d) => {
    const iso = dayDate(monday, d);
    return (!r.firstDate || iso >= r.firstDate) && (!r.lastDate || iso <= r.lastDate);
  }).join("");
  return rows.flatMap((r) => {
    if (!r.days) return r.firstDate && r.lastDate && (r.lastDate < monday || r.firstDate > plus(monday, 6)) ? [] : [r];
    const days = keep(r, r.days);
    const meetings = r.meetings?.map((x) => ({ ...x, days: keep(r, x.days) })).filter((x) => x.days);
    if (!days && !meetings?.length) return [];
    return [{ ...r, days: days || meetings![0]!.days, meetings: r.meetings ? meetings ?? null : r.meetings }];
  });
}

/** The week that holds `today`, if the term has it. */
export const weekOf = (weeks: Week[], today: string) => weeks.find((w) => today >= w.monday && today <= w.sunday) ?? null;

import { Pool } from "pg";
import { campusTime } from "./campus-time";
import { type Activity, activity } from "./scheduling-activity";
import { type Affected, healthKey } from "./scheduling-health";
import { type Category, category, type Finding, LOW_ENROLMENT, lowEnrolment, ruleTitle } from "./scheduling-issues";
import { DAYS, hours, layout, type Meeting, pick, sourceMeetings, type View } from "./timetable";
import { baseName, exportRecords, fileName, runLabels, termName, toCsv, toIcs } from "./timetable-export";
import { type ExportDoc, toDocx, toPdf, toXlsx } from "./timetable-formats";

/**
 * The course scheduler's database (schema course_scheduling, filled by course-scheduler/real/load_real.py and the checker).
 * It is a separate database from Digi's own, set with COURSE_SCHEDULING_DATABASE_URL. Read only: the portal never changes a timetable here yet.
 */
export const schedulingEnabled = () => !!process.env.COURSE_SCHEDULING_DATABASE_URL;

const g = globalThis as { __schedPool?: Pool };

/**
 * Neon gives addresses with sslmode=require. The pg driver already treats that as verify-full (certificate and host checked), but warns
 * that the meaning will change; saying verify-full outright keeps today's strict check and the warning away.
 */
export function strictTls(url: string): string {
  try {
    const u = new URL(url);
    if (["prefer", "require", "verify-ca"].includes(u.searchParams.get("sslmode") ?? "")) u.searchParams.set("sslmode", "verify-full");
    return u.toString();
  } catch {
    return url;
  }
}

function pool(): Pool {
  if (!g.__schedPool) {
    g.__schedPool = new Pool({ connectionString: strictTls(process.env.COURSE_SCHEDULING_DATABASE_URL!), max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000 });
    g.__schedPool.on("error", (e) => console.error("course scheduling db pool error", e.message));
  }
  return g.__schedPool;
}

/** Timetables a term starts from: Newman's own file, or a rollover from an earlier term (Plan next term). The rest are drafts. */
const STARTS = ["actual-timetable", "rollover"];

export type Run = {
  id: number; term: string; label: string; checked: boolean; findings: number;
  original: boolean;          // where the term starts: the timetable the university ran, or a rollover; not a draft
  createdAt: string;          // ISO time the timetable was saved
  createdBy: string | null;   // who made it (an email for drafts made in the portal)
  approvedAt?: string | null; // when it was approved, if it was
  clashes: number;            // real clashes, counted exactly as the Issues page counts them
  byCategory: Record<Category, number>;        // every finding, by where the Issues page puts it
  clashKinds: { rule: string; title: string; n: number }[];   // the real clashes by kind, most first
  affected: Affected;                          // how many different classes each health parameter touches (see scheduling-health)
};

export type SectionInfo = {
  id: string; title: string; when: { days: string; start: string; end: string } | null; room: string | null; instructor: string | null; enrolled: number | null;
  note: string | null;   // what the solver did with it in a draft ("New room (was none).", or why it couldn't be placed)
};

/**
 * Sections the university no longer offers (left out of a newer import of their term) have is_active false; older timetables still show
 * them. The scheduler adds the column the first time it imports or checks; until then every section counts as offered.
 */
let activeColumn: Promise<boolean> | null = null;
async function offered(alias: string): Promise<string> {
  activeColumn ??= pool().query(
    `select 1 from information_schema.columns where table_schema = 'course_scheduling' and table_name = 'sections' and column_name = 'is_active'`,
  ).then((r) => r.rowCount! > 0, (e) => { activeColumn = null; throw e; });
  if (!(await activeColumn)) { activeColumn = null; return "true"; }   // look again next time: the scheduler may add it any moment
  return `${alias}.is_active`;
}

// pg reads a `date` as local midnight, so its local parts are the calendar date
const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null);

const PLAIN = new Set(["Kept as run.", "As run by the university", "The file gives no time, room or instructor", "No set time: kept as given."]);

type Touched = Record<keyof Affected, Set<string>>;
const sizes = (t?: Touched): Affected => ({ clash: t?.clash.size ?? 0, missing: t?.missing.size ?? 0, students: t?.students.size ?? 0, wishes: t?.wishes.size ?? 0 });

/** Every timetable we have, newest first, with plain names (see runLabels). */
export async function listRuns(): Promise<Run[]> {
  const [{ rows }, counts, secs] = await Promise.all([
    pool().query(
      `select r.run_id, r.term_id, r.solver_version, r.created_at, r.created_by, r.approved_at, count(v.violation_id)::int as n
         from course_scheduling.schedule_runs r left join course_scheduling.rule_violations v using (run_id)
        group by r.run_id order by r.run_id desc`),
    // one row per kind of finding, so real clashes are counted by the same rule the Issues page uses (category)
    pool().query(
      `select run_id, rule_code, severity, basis, count(*)::int as n from course_scheduling.rule_violations group by 1, 2, 3, 4`),
    pool().query(
      `select run_id, rule_code, severity, basis, array_agg(distinct sid) as sids
         from course_scheduling.rule_violations, unnest(section_ids) as sid group by 1, 2, 3, 4`),
  ]);
  const touched = new Map<number, Touched>();
  for (const c of secs.rows) {
    const id = Number(c.run_id), key = healthKey({ rule: c.rule_code, severity: c.severity, basis: c.basis });
    if (!key) continue;
    if (!touched.has(id)) touched.set(id, { clash: new Set(), missing: new Set(), students: new Set(), wishes: new Set() });
    for (const sid of c.sids as string[]) touched.get(id)![key].add(sid);
  }
  const clashes = new Map<number, number>();
  const cats = new Map<number, Record<Category, number>>();
  const kinds = new Map<number, Map<string, number>>();
  for (const c of counts.rows) {
    const id = Number(c.run_id), cat = category({ rule: c.rule_code, severity: c.severity, basis: c.basis });
    if (!cats.has(id)) cats.set(id, { clash: 0, missing: 0, review: 0, guessed: 0, wish: 0, practice: 0 });
    cats.get(id)![cat] += c.n;
    if (cat !== "clash") continue;
    clashes.set(id, (clashes.get(id) ?? 0) + c.n);
    if (!kinds.has(id)) kinds.set(id, new Map());
    kinds.get(id)!.set(c.rule_code, (kinds.get(id)!.get(c.rule_code) ?? 0) + c.n);
  }
  const names = runLabels(rows.map((r) => ({ id: Number(r.run_id), term: r.term_id, kind: r.solver_version })));
  return rows.map((r) => ({
    id: Number(r.run_id), term: r.term_id, findings: r.n, checked: r.n > 0, label: names.get(Number(r.run_id))!.label,
    original: STARTS.includes(r.solver_version), createdAt: new Date(r.created_at).toISOString(), createdBy: r.created_by ?? null,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    clashes: clashes.get(Number(r.run_id)) ?? 0,
    byCategory: cats.get(Number(r.run_id)) ?? { clash: 0, missing: 0, review: 0, guessed: 0, wish: 0, practice: 0 },
    affected: sizes(touched.get(Number(r.run_id))),
    clashKinds: [...(kinds.get(Number(r.run_id)) ?? new Map<string, number>())].map(([rule, n]) => ({ rule, title: ruleTitle(rule), n })).sort((a, b) => b.n - a.n),
  }));
}

/** The checker's saved findings for one timetable, and what the page needs to describe each section involved. */
export async function issuesFor(runId: number): Promise<{ findings: Finding[]; sections: Record<string, SectionInfo> }> {
  const { rows } = await pool().query(
    `select rule_code, severity, basis, section_ids, detail, fixes from course_scheduling.rule_violations where run_id = $1 order by violation_id`, [runId]);
  const findings: Finding[] = rows.map((r) => ({ rule: r.rule_code, severity: r.severity, basis: r.basis, sections: r.section_ids, detail: r.detail, fixes: r.fixes ?? [] }));
  // classes at a set time with few or no students: listed for review, never moved by a suggested fix
  const low = await pool().query(
    `select s.section_id as id, s.enrolled from course_scheduling.sections s
       join course_scheduling.schedule_assignments a on a.section_id = s.section_id and a.run_id = $1 and a.slot_id is not null
      where s.is_active and s.slot_kind is not null and coalesce(s.enrolled, 0) < $2`, [runId, LOW_ENROLMENT]);
  findings.push(...lowEnrolment(low.rows));
  const ids = [...new Set(findings.flatMap((f) => f.sections))];
  const sections: Record<string, SectionInfo> = {};
  if (ids.length) {
    const info = await pool().query(
      `select s.section_id, coalesce(src.course_title, s.course_id) as title, s.enrolled, a.room_id, a.reason, f.name as instructor,
              t.days, to_char(t.start_time, 'HH24:MI') as st, to_char(t.end_time, 'HH24:MI') as et
         from course_scheduling.sections s
         left join course_scheduling.source_sections src on src.section_id = s.section_id
         left join course_scheduling.schedule_assignments a on a.section_id = s.section_id and a.run_id = $1
         left join course_scheduling.time_slots t on t.slot_id = a.slot_id
         left join course_scheduling.faculty f on f.faculty_id = a.faculty_id
        where s.section_id = any($2)`, [runId, ids]);
    for (const r of info.rows) {
      sections[r.section_id] = {
        id: r.section_id, title: r.title, enrolled: r.enrolled, room: r.room_id, instructor: r.instructor,
        when: r.days ? { days: r.days, start: r.st, end: r.et } : null,
        note: r.reason && !PLAIN.has(r.reason) ? r.reason : null,
      };
    }
  }
  return { findings, sections };
}

/** Every section in one timetable, ready for the week view, and the term's student groups (guessed until Newman sends real ones). */
export async function timetableFor(runId: number): Promise<{ rows: Meeting[]; groups: Record<string, { label: string; courses: string[] }> }> {
  const term = (await pool().query(`select term_id from course_scheduling.schedule_runs where run_id = $1`, [runId])).rows[0]?.term_id as string | undefined;
  if (!term) return { rows: [], groups: {} };
  const active = await offered("s");
  const [secs, probs, grp, span] = await Promise.all([
    pool().query(
      `select s.section_id, s.course_id, coalesce(src.course_title, s.course_id) as title, s.enrolled, s.seat_cap, s.delivery_mode, s.slot_kind,
              s.first_date, s.last_date, t.days, to_char(t.start_time, 'HH24:MI') as st, to_char(t.end_time, 'HH24:MI') as et,
              src.days as src_days, src.begin_times as src_begins, src.end_times as src_ends,
              a.room_id, r.room_type, b.name as building, r.capacity as room_cap, 'capacity' = any(r.estimated) as room_cap_guessed, f.name as instructor, a.reason, cs.combine_id
         from course_scheduling.sections s
         left join course_scheduling.schedule_assignments a on a.section_id = s.section_id and a.run_id = $1
         left join course_scheduling.source_sections src on src.section_id = s.section_id
         left join course_scheduling.time_slots t on t.slot_id = a.slot_id
         left join course_scheduling.rooms r on r.room_id = a.room_id
         left join course_scheduling.buildings b on b.building_id = r.building_id
         left join course_scheduling.faculty f on f.faculty_id = a.faculty_id
         left join course_scheduling.combined_sections cs on cs.section_id = s.section_id
        where s.term_id = $2 and (${active} or a.section_id is not null)   -- no longer offered: only in the timetables that had it
        order by s.section_id`, [runId, term]),
    pool().query(`select unnest(section_ids) as sid, rule_code, basis from course_scheduling.rule_violations where run_id = $1 and severity = 'hard'`, [runId]),
    pool().query(
      `select g.group_id, g.label, array_agg(gc.course_id order by gc.course_id) as courses
         from course_scheduling.student_groups g join course_scheduling.student_group_courses gc using (group_id)
        where g.term_id = $1 group by g.group_id, g.label`, [term]),
    pool().query(`select min(first_date) as a, max(last_date) as b from course_scheduling.sections s where term_id = $1 and ${active}`, [term]),
  ]);
  const problems = new Map<string, { rule: string; basis: string }[]>();
  for (const p of probs.rows) problems.set(p.sid, [...(problems.get(p.sid) ?? []), { rule: p.rule_code, basis: p.basis }]);
  const { a: termStart, b: termEnd } = span.rows[0] as { a: Date | null; b: Date | null };
  const mid = termStart && termEnd ? (termStart.getTime() + termEnd.getTime()) / 2 : null;
  const half = (first: Date | null, last: Date | null): Meeting["half"] => {
    if (!mid || !first || !last || !termStart || !termEnd) return null;
    if (last.getTime() <= mid) return "first";
    if (first.getTime() >= mid) return "second";
    return null;
  };
  const rows: Meeting[] = secs.rows.map((r) => ({
    id: r.section_id, course: r.course_id, title: r.title, days: r.days, start: r.st, end: r.et, room: r.room_id, roomType: r.room_type, building: r.building ?? null, roomCap: r.room_cap ?? null, roomCapGuessed: !!r.room_cap_guessed,
    instructor: r.instructor, enrolled: r.enrolled, seats: r.seat_cap, mode: r.delivery_mode, needsTime: !!r.slot_kind,
    half: half(r.first_date, r.last_date), together: r.combine_id, reason: r.reason && !PLAIN.has(r.reason) ? r.reason : null, why: r.reason ?? null,
    meetings: sourceMeetings(r.src_days, r.src_begins, r.src_ends, r.days, r.st, r.et),
    problems: problems.get(r.section_id) ?? [], firstDate: ymd(r.first_date), lastDate: ymd(r.last_date),
  }));
  const groups: Record<string, { label: string; courses: string[] }> = {};
  for (const g of grp.rows) groups[g.group_id] = { label: g.label, courses: g.courses };
  return { rows, groups };
}

export type ExportFormat = "csv" | "xlsx" | "docx" | "pdf" | "ics";
export const EXPORT_FORMATS: ExportFormat[] = ["pdf", "xlsx", "docx", "csv", "ics"];
const MIME: Record<ExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  ics: "text/calendar; charset=utf-8",
};
const VIEW_NAME: Record<View, string> = { room: "Room", instructor: "Instructor", subject: "Subject", group: "Student group" };

type ExportSource = NonNullable<Awaited<ReturnType<typeof exportSource>>>;
type ExportFile = { name: string; type: string; body: string | Buffer };
export type ExportItem = { scope: "all" } | { scope: "view"; view: View; key: string };

/** One file, made from a timetable already read. null = nothing in this timetable for that room, instructor, subject or group. */
async function makeFile(src: ExportSource, format: ExportFormat, item: ExportItem, by?: string): Promise<ExportFile | null> {
  let rows = src.rows, scope: string | null = null, scopeName = "";
  if (item.scope === "view") {
    rows = pick(src.rows, item.view, item.key, src.groups);
    if (!rows.length) return null;
    const what = item.view === "group" ? src.groups[item.key]?.label ?? item.key : item.key;
    scope = `${VIEW_NAME[item.view]} ${what}`;
    scopeName = what;
  }
  const name = `${baseName(src.label, scopeName)}.${format}`;
  if (format === "csv") return { name, type: MIME.csv, body: toCsv(rows, src.base, ruleTitle) };
  if (format === "ics") return { name, type: MIME.ics, body: toIcs(rows, scope ? `${scope} · ${src.label}` : src.label) };
  const blocks = scope ? layout(rows) : [];
  const [lo, hi] = hours(blocks);
  const doc: ExportDoc = {
    title: src.label, scope,
    generated: `Exported ${campusTime(new Date())}${by ? ` by ${by}` : ""}`,
    records: exportRecords(rows, src.base, ruleTitle),
    week: scope ? { days: DAYS.filter((d) => (d !== "S" && d !== "U") || blocks.some((b) => b.day === d)), blocks, lo, hi } : null,
  };
  const body = format === "xlsx" ? await toXlsx(doc) : format === "docx" ? await toDocx(doc) : await toPdf(doc);
  return { name, type: MIME[format], body };
}

/**
 * One timetable as a file to download, in any of the formats, either every section ("all") or what the Timetable page shows for one room,
 * instructor, subject or student group ("view"). A draft is compared with the timetable it was made from (the Changed columns).
 * null = no such timetable, or no such room/instructor/subject/group in it.
 */
export async function exportTimetable(runId: number, q: { format: ExportFormat; scope: "all" | "view"; view?: View; key?: string; by?: string }):
  Promise<ExportFile | null> {
  if (q.scope === "view" && (!q.view || !q.key)) return null;
  const src = await exportSource(runId);
  if (!src) return null;
  return makeFile(src, q.format, q.scope === "view" ? { scope: "view", view: q.view!, key: q.key! } : { scope: "all" }, q.by);
}

export const MAX_EXPORT_FILES = 400;

/**
 * Several files at once: every chosen format for every chosen item (the whole timetable, or each room, instructor, subject or group
 * ticked), from one read of the timetable. One file comes back as itself; more come back as one .zip.
 * null = no such timetable, or none of the items has any section.
 */
export async function exportBundle(runId: number, q: { formats: ExportFormat[]; items: ExportItem[]; zipName: string; by?: string }):
  Promise<ExportFile | null> {
  const src = await exportSource(runId);
  if (!src) return null;
  const files: ExportFile[] = [];
  for (const item of q.items) {
    for (const format of q.formats) {
      const f = await makeFile(src, format, item, q.by);
      if (f) files.push(f);
    }
  }
  if (!files.length) return null;
  if (files.length === 1) return files[0];
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const used = new Set<string>();
  for (const f of files) {
    let name = f.name;
    for (let n = 2; used.has(name); n++) name = f.name.replace(/(\.\w+)$/, `-${n}$1`);   // two keys with the same plain name
    used.add(name);
    zip.file(name, f.body);
  }
  const body = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { name: `${baseName(src.label, q.zipName)}.zip`, type: "application/zip", body };
}

/** A timetable as a CSV file for Excel (every section). Kept for the old download link; exportTimetable does every format. */
export async function exportCsv(runId: number): Promise<{ name: string; csv: string } | null> {
  const src = await exportSource(runId);
  return src && { name: fileName(src.label), csv: toCsv(src.rows, src.base, ruleTitle) };
}

/** What every download is made from: the timetable's sections and groups, its plain name, and the timetable a draft was made from. */
async function exportSource(runId: number) {
  const run = (await pool().query(`select term_id, solver_version, settings from course_scheduling.schedule_runs where run_id = $1`, [runId])).rows[0];
  if (!run) return null;
  const { rows, groups } = await timetableFor(runId);
  const fromRun = Number(run.settings?.from_run);
  let base: Parameters<typeof toCsv>[1] = null;
  if (Number.isInteger(fromRun) && fromRun > 0) {
    const b = await pool().query(
      `select a.section_id, t.days, to_char(t.start_time, 'HH24:MI') as st, a.room_id, f.name as instructor
         from course_scheduling.schedule_assignments a
         left join course_scheduling.time_slots t on t.slot_id = a.slot_id
         left join course_scheduling.faculty f on f.faculty_id = a.faculty_id
        where a.run_id = $1`, [fromRun]);
    base = new Map(b.rows.map((r) => [r.section_id, { days: r.days, start: r.st, room: r.room_id, instructor: r.instructor }]));
  }
  const all = (await pool().query(`select run_id, term_id, solver_version from course_scheduling.schedule_runs where term_id = $1`, [run.term_id])).rows;
  const me = runLabels(all.map((r) => ({ id: Number(r.run_id), term: r.term_id, kind: r.solver_version }))).get(runId)!;
  return { label: me.label, rows, groups, base };
}

/** One import of the university's file for a term: an original timetable. */
export type TermImport = { runId: number; label: string; at: string; by: string | null; file: string | null };

/** Screen 2, Term data: what is loaded for one term, what is real and what is guessed, and what is missing. */
export type TermSummary = {
  term: string; terms: string[];
  imports: TermImport[];                    // newest first; the first is the one the numbers below describe
  sections: { offered: number; dropped: number; inPerson: number; onlineLive: number; online: number; arranged: number };
  missing: { instructor: number; time: number; room: number };
  rooms: { used: number; guessed: number };
  instructors: { teaching: number; guessedLoad: number; availabilityMock: number; availabilityGiven: number };
  guessed: { seatCaps: number; studentGroups: number; labLinks: number };
};

export async function termSummary(wanted?: string): Promise<TermSummary | null> {
  const origs = (await pool().query(
    `select run_id, term_id, created_at, created_by, case when solver_version = 'actual-timetable' then settings->>'source_file' end as file,
            settings->>'from_term' as rolled from course_scheduling.schedule_runs
      where solver_version = any($1) order by run_id desc`, [STARTS])).rows;
  if (!origs.length) return null;
  const terms = [...new Set(origs.map((r) => r.term_id as string))].sort().reverse();
  const term = wanted && terms.includes(wanted) ? wanted : origs[0].term_id as string;
  const all = (await pool().query(`select run_id, term_id, solver_version from course_scheduling.schedule_runs where term_id = $1`, [term])).rows;
  const names = runLabels(all.map((r) => ({ id: Number(r.run_id), term: r.term_id, kind: r.solver_version })));
  const imports = origs.filter((r) => r.term_id === term).map((r) => ({
    runId: Number(r.run_id), label: names.get(Number(r.run_id))!.label, at: new Date(r.created_at).toISOString(),
    by: r.created_by === "real/load_real.py" ? "Scheduler team" : r.created_by ?? null, file: r.file ?? (r.rolled ? `Rolled over from ${termName(r.rolled)}` : null),
  }));
  const run = imports[0].runId;
  const active = await offered("s");
  const [sec, gaps, rooms, fac, grp] = await Promise.all([
    pool().query(
      `select count(*) filter (where ${active})::int as offered, count(*) filter (where not ${active})::int as dropped,
              count(*) filter (where ${active} and delivery_mode = 'IN_PERSON')::int as in_person,
              count(*) filter (where ${active} and delivery_mode = 'ONLINE_LIVE')::int as online_live,
              count(*) filter (where ${active} and delivery_mode = 'ONLINE_ASYNC')::int as online,
              count(*) filter (where ${active} and delivery_mode = 'ARRANGED')::int as arranged,
              count(*) filter (where ${active} and 'seat_cap' = any(estimated))::int as seat_caps,
              count(*) filter (where ${active} and linked_section_id is not null and 'linked_section_id' = any(estimated))::int as lab_links
         from course_scheduling.sections s where term_id = $1`, [term]),
    pool().query(
      `select count(*) filter (where a.faculty_id is null)::int as instructor,
              count(*) filter (where s.slot_kind is not null and a.slot_id is null)::int as time,
              count(*) filter (where s.required_room_type is not null and a.slot_id is not null and a.room_id is null)::int as room
         from course_scheduling.sections s left join course_scheduling.schedule_assignments a on a.section_id = s.section_id and a.run_id = $2
        where s.term_id = $1 and ${active}`, [term, run]),
    pool().query(
      `select count(*)::int as used, count(*) filter (where 'capacity' = any(r.estimated) or 'room_type' = any(r.estimated))::int as guessed
         from course_scheduling.rooms r where r.room_id in (select room_id from course_scheduling.schedule_assignments where run_id = $1)`, [run]),
    pool().query(
      `with t as (select distinct faculty_id from course_scheduling.schedule_assignments where run_id = $1 and faculty_id is not null)
       select (select count(*) from t)::int as teaching,
              (select count(*) from course_scheduling.faculty f join t using (faculty_id) where 'max_credit_load' = any(f.estimated))::int as guessed_load,
              (select count(distinct faculty_id) from course_scheduling.faculty_availability join t using (faculty_id) where source = 'mock')::int as mock,
              (select count(distinct faculty_id) from course_scheduling.faculty_availability join t using (faculty_id) where source = 'given')::int as given`, [run]),
    pool().query(`select count(*)::int as n from course_scheduling.student_groups where term_id = $1 and source = 'mock_level'`, [term]),
  ]);
  const s = sec.rows[0], g = gaps.rows[0], r = rooms.rows[0], f = fac.rows[0];
  return {
    term, terms, imports,
    sections: { offered: s.offered, dropped: s.dropped, inPerson: s.in_person, onlineLive: s.online_live, online: s.online, arranged: s.arranged },
    missing: { instructor: g.instructor, time: g.time, room: g.room },
    rooms: { used: r.used, guessed: r.guessed },
    instructors: { teaching: f.teaching, guessedLoad: f.guessed_load, availabilityMock: f.mock, availabilityGiven: f.given },
    guessed: { seatCaps: s.seat_caps, studentGroups: grp.rows[0].n, labLinks: s.lab_links },
  };
}

/** One section on Term data > Classes, as the latest original timetable of its term has it. */
export type TermClass = {
  id: string; title: string; credits: number; enrolled: number | null; seats: number; seatsGuessed: boolean; mode: string; subterm: string | null;
  firstDate: string | null; lastDate: string | null;   // when the class runs, from the file (YYYY-MM-DD)
  days: string | null; start: string | null; end: string | null; needsTime: boolean; room: string | null; roomType: string | null;
  roomTypeGuessed: boolean; instructor: string | null; labOf: string | null; labOfGuessed: boolean; offered: boolean;
  institute?: string | null;                                          // Newman's division code from the file (AS, ES, HP, SB, CS)
  meetings?: { days: string; start: string; end: string }[] | null;   // when it meets at different times on different days (NU-101)
};

/**
 * The file's own meetings for a class that meets at different times on different days ("M; T", "08:00; 18:00", "08:50; 21:00"), but
 * only while the timetable still has it at one of those times: once the Scheduler moves it, the file's times no longer hold.
 */
export function fileMeetings(days: string | null, begins: string | null, ends: string | null, start: string | null): TermClass["meetings"] {
  if (!days || !begins || !ends) return null;
  const d = days.split(";").map((x) => x.trim()), b = begins.split(";").map((x) => x.trim().slice(0, 5)), e = ends.split(";").map((x) => x.trim().slice(0, 5));
  if (d.length < 2 || d.length !== b.length || d.length !== e.length || d.some((x) => !x) || !start || !b.includes(start)) return null;
  return d.map((x, i) => ({ days: x.replace(/\s+/g, ""), start: b[i]!, end: e[i]! }));
}
/** One room on Term data > Rooms: how big, what kind, and how much this term uses it. */
export type TermRoom = {
  id: string; building: string; capacity: number; capacityGuessed: boolean; type: string; typeGuessed: boolean;
  sections: number; hours: number; biggestClass: number | null;
};
/** One instructor on Term data > Instructors: what they teach against their (guessed) maximum, and their availability. */
export type TermInstructor = {
  id: string; name: string; employment: string; employmentGuessed: boolean; maxLoad: number; maxLoadGuessed: boolean;
  credits: number; sections: number; noTime: number; unavailable: number; preferred: number; availability: "given" | "mock" | "none";
};

/** Everything Term data's tabs list, for the latest original timetable of one term. */
export async function termData(term: string, runId: number): Promise<{ classes: TermClass[]; rooms: TermRoom[]; instructors: TermInstructor[] }> {
  const active = await offered("s");
  const [cls, rooms, fac] = await Promise.all([
    pool().query(
      `select s.section_id, coalesce(src.course_title, s.course_id) as title, src.division, src.days as file_days, src.begin_times, src.end_times, s.credits, s.enrolled, s.seat_cap, s.delivery_mode, s.subterm,
              to_char(s.first_date, 'YYYY-MM-DD') as first_date, to_char(s.last_date, 'YYYY-MM-DD') as last_date,
              'seat_cap' = any(s.estimated) as seats_guessed, s.slot_kind is not null as needs_time,
              s.required_room_type, 'required_room_type' = any(s.estimated) as room_type_guessed,
              s.linked_section_id, 'linked_section_id' = any(s.estimated) as lab_guessed, ${active} as offered,
              t.days, to_char(t.start_time, 'HH24:MI') as st, to_char(t.end_time, 'HH24:MI') as et, a.room_id, f.name as instructor
         from course_scheduling.sections s
         left join course_scheduling.source_sections src on src.section_id = s.section_id
         left join course_scheduling.schedule_assignments a on a.section_id = s.section_id and a.run_id = $2
         left join course_scheduling.time_slots t on t.slot_id = a.slot_id
         left join course_scheduling.faculty f on f.faculty_id = a.faculty_id
        where s.term_id = $1
        order by s.section_id`, [term, runId]),
    pool().query(
      `select r.room_id, r.building_id, r.capacity, r.room_type, 'capacity' = any(r.estimated) as cap_guessed, 'room_type' = any(r.estimated) as type_guessed,
              count(a.section_id)::int as sections, max(s.enrolled) as biggest,
              coalesce(sum(extract(epoch from (t.end_time - t.start_time)) / 60 * length(t.days)), 0)::int as minutes
         from course_scheduling.rooms r
         join course_scheduling.schedule_assignments a on a.room_id = r.room_id and a.run_id = $1
         join course_scheduling.sections s on s.section_id = a.section_id
         left join course_scheduling.time_slots t on t.slot_id = a.slot_id
        group by r.room_id order by r.room_id`, [runId]),
    pool().query(
      `select f.faculty_id, f.name, f.employment, 'employment' = any(f.estimated) as emp_guessed, f.max_credit_load,
              'max_credit_load' = any(f.estimated) as load_guessed,
              coalesce(sum(s.credits), 0)::float as credits, count(a.section_id)::int as sections,
              count(a.section_id) filter (where s.slot_kind is not null and a.slot_id is null)::int as no_time,
              (select count(*) from course_scheduling.faculty_availability v where v.faculty_id = f.faculty_id and v.kind = 'unavailable')::int as unavailable,
              (select count(*) from course_scheduling.faculty_availability v where v.faculty_id = f.faculty_id and v.kind = 'preferred')::int as preferred,
              (select case when bool_or(v.source = 'given') then 'given' when count(*) > 0 then 'mock' else 'none' end
                 from course_scheduling.faculty_availability v where v.faculty_id = f.faculty_id) as availability
         from course_scheduling.faculty f
         join course_scheduling.schedule_assignments a on a.faculty_id = f.faculty_id and a.run_id = $1
         join course_scheduling.sections s on s.section_id = a.section_id
        group by f.faculty_id order by f.name`, [runId]),
  ]);
  return {
    classes: cls.rows.map((r) => ({
      id: r.section_id, title: r.title, credits: Number(r.credits), enrolled: r.enrolled, seats: r.seat_cap, seatsGuessed: r.seats_guessed,
      mode: r.delivery_mode, subterm: r.subterm, firstDate: r.first_date, lastDate: r.last_date, days: r.days, start: r.st, end: r.et, needsTime: r.needs_time, room: r.room_id,
      roomType: r.required_room_type, roomTypeGuessed: r.room_type_guessed, instructor: r.instructor,
      labOf: r.linked_section_id, labOfGuessed: r.lab_guessed, offered: r.offered,
      institute: r.division || null, meetings: fileMeetings(r.file_days, r.begin_times, r.end_times, r.st),
    })),
    rooms: rooms.rows.map((r) => ({
      id: r.room_id, building: r.building_id, capacity: r.capacity, capacityGuessed: r.cap_guessed, type: r.room_type, typeGuessed: r.type_guessed,
      sections: r.sections, hours: Math.round((r.minutes / 60) * 10) / 10, biggestClass: r.biggest,
    })),
    instructors: fac.rows.map((r) => ({
      id: r.faculty_id, name: r.name, employment: r.employment, employmentGuessed: r.emp_guessed, maxLoad: Number(r.max_credit_load),
      maxLoadGuessed: r.load_guessed, credits: r.credits, sections: r.sections, noTime: r.no_time,
      unavailable: r.unavailable, preferred: r.preferred, availability: r.availability,
    })),
  };
}

/** One semester for the Dashboard's picker: its name, dates, and whether its term file has been imported. */
export type Semester = { id: string; name: string; start: string | null; end?: string | null; imported: boolean; drafts: number };

/**
 * Every semester to choose from, newest first: Newman's academic calendar (course_planning, read only) plus any term with a timetable.
 * If the calendar can't be read, only the imported terms are listed.
 */
export async function semesters(): Promise<Semester[]> {
  const runs = (await pool().query(
    `select term_id, count(*) filter (where solver_version = any($1))::int as originals,
            count(*) filter (where not solver_version = any($1))::int as drafts
       from course_scheduling.schedule_runs group by term_id`, [STARTS])).rows;
  const byTerm = new Map(runs.map((r) => [r.term_id as string, { imported: r.originals > 0, drafts: Number(r.drafts) }]));
  let cal: { term_id: string; term_name: string; start_date: Date | null; end_date: Date | null }[] = [];
  try {
    cal = (await pool().query(`select term_id, term_name, start_date, end_date from course_planning.academic_terms`)).rows;
  } catch (e) {
    console.error("scheduling semesters: calendar not readable", (e as Error).message);
  }
  const out = new Map<string, Semester>();
  const ymd = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : null);
  for (const c of cal) out.set(c.term_id, { id: c.term_id, name: c.term_name, start: ymd(c.start_date), end: ymd(c.end_date), imported: false, drafts: 0 });
  for (const [id, r] of byTerm) out.set(id, { ...(out.get(id) ?? { id, name: id, start: null }), imported: r.imported, drafts: r.drafts });
  return [...out.values()].sort((a, b) => (b.start ?? b.id).localeCompare(a.start ?? a.id));
}

/** How many classes a term offers (for a timetable's health score). */
export async function offeredCount(term: string): Promise<number> {
  const active = await offered("s");
  return Number((await pool().query(`select count(*) filter (where ${active})::int as n from course_scheduling.sections s where term_id = $1`, [term])).rows[0].n);
}

/** Everything done in course scheduling, newest first: imports, generated drafts, hand edits, approvals (see scheduling-activity). */
export async function schedulingHistory(): Promise<Activity[]> {
  const { rows } = await pool().query(
    `select run_id, term_id, solver_version, created_at, created_by, approved_at, approved_by, settings
       from course_scheduling.schedule_runs order by run_id`);
  return activity(rows.map((r) => ({
    id: Number(r.run_id), term: r.term_id, kind: r.solver_version, createdAt: new Date(r.created_at).toISOString(), createdBy: r.created_by ?? null,
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null, approvedBy: r.approved_by ?? null,
    settings: typeof r.settings === "string" ? JSON.parse(r.settings) : r.settings ?? null,
  })));
}

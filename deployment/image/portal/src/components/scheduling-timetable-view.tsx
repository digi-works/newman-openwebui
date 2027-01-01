"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, MousePointerClick, MoveRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoveClassDialog } from "@/components/scheduling-move-dialog";
import { ExportMenu } from "@/components/scheduling-export-menu";
import { LatestTag, RunPicker } from "@/components/scheduling-run-picker";
import { latestDrafts } from "@/lib/scheduling-runs";
import { SegmentedTabs } from "@/components/segmented-tabs";
import type { Run, Semester } from "@/lib/course-scheduling";
import { ruleTitle, sectionName } from "@/lib/scheduling-issues";
import { type Block, DAY_NAME, DAYS, dayLabel, type Meeting, type View, dayNames, hasClash, hours, inWeek, layout, options, pick, termWeeks, time12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SemesterPicker } from "@/components/scheduling-semester-picker";

type Groups = Record<string, { label: string; courses: string[] }>;
type Props =
  | { state: "off" | "empty" | "error" }
  | { state: "ok"; runs: Run[]; run: Run; semesters: Semester[]; rows: Meeting[]; groups: Groups; view: View; choice: string | null; canMove?: boolean };

const VIEWS: { value: View; label: string }[] = [
  { value: "instructor", label: "Instructor" }, { value: "room", label: "Room" }, { value: "subject", label: "Subject" }, { value: "group", label: "Student group" },
];
const hhmm = (min: number) => time12(`${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);
const PX = 0.8;   // pixels per minute: 7 am to 10 pm fits on a screen (NU-120)

function Title({ latest }: { latest?: boolean }) {
  return (
    <div>
      <h1 className="flex items-center gap-2.5 text-3xl font-semibold tracking-tight">Timetable{latest && <LatestTag label="Latest draft" />}</h1>
      <p className="text-sm text-muted-foreground">The week for one room, instructor, subject or student group. Hover a class to see its room; click it for details.</p>
    </div>
  );
}

const place = (m: Meeting) => m.room ?? (m.mode === "ONLINE_LIVE" ? "online, live" : m.mode === "ONLINE_ASYNC" ? "online" : "no room");
const when = (m: Meeting) => (m.days && m.start && m.end ? `${m.days.split("").map((d) => DAY_NAME[d]).join(" ")} ${time12(m.start)} to ${time12(m.end)}` : "No set time");

const PLAIN_REASON = new Set(["Kept as run.", "As run by the university", "No set time: kept as given."]);

/** Why the class is where it is: the solver's reason in a draft; in Newman's own timetable, that Newman put it there. */
function whyHere(m: Meeting): string | null {
  const r = m.why ?? m.reason;
  if (r && !PLAIN_REASON.has(r)) return r.replace(/\b\d{4}[A-Z]{2}-[A-Z]+\d+-\w+\b/g, sectionName).replace(/\(was ([MTWRFSU]+)-(\d{2})(\d{2})-(\d{2})(\d{2})\)/, (_, d, a, b, c, e) => `(was ${d} ${time12(`${a}:${b}`)} to ${time12(`${c}:${e}`)})`);
  return null;
}

function Status({ m }: { m: Meeting }) {
  const hard = m.problems.filter((p) => p.basis === "real");
  if (m.needsTime && !m.days) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Not placed</span>;
  if (hard.length) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-950/50 dark:text-red-300">{hard.length === 1 ? "1 problem" : `${hard.length} problems`}</span>;
  return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">No problems</span>;
}

function Details({ m, runId, onClose, onMove }: { m: Meeting | null; runId: number; onClose: () => void; onMove?: () => void }) {
  if (!m) {
    return (
      <aside className="flex items-center gap-3 rounded-2xl border border-dashed bg-card p-4 text-sm text-muted-foreground">
        <MousePointerClick className="size-5 shrink-0" /> Click a class to see its details.
      </aside>
    );
  }
  const hard = m.problems.filter((p) => p.basis === "real");
  const why = whyHere(m);
  return (
    <aside className="space-y-3 rounded-2xl border-2 border-primary/30 bg-card p-4 text-sm">
      <div className="flex items-start gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <span className="font-mono font-semibold">{sectionName(m.id)}</span>
          <Status m={m} />
        </div>
        <button aria-label="Close" onClick={onClose} className="rounded-md p-1 hover:bg-muted"><X className="size-4" /></button>
      </div>
      <div>
        <div className="font-medium">{m.title}</div>
        <div className="mt-1 text-muted-foreground">
          {m.meetings ? (
            <>
              {m.meetings.map((x, i) => <div key={i}>{dayNames(x.days)} {time12(x.start)} to {time12(x.end)}</div>)}
              <div>{m.half && `${m.half === "first" ? "First" : "Second"} 8 weeks · `}{place(m)}</div>
            </>
          ) : <>{when(m)}{m.half && ` · ${m.half === "first" ? "first" : "second"} 8 weeks`} · {place(m)}</>}
        </div>
        <div className="text-muted-foreground">{m.instructor ?? "No instructor yet (Staff TBD)"} · {m.enrolled ?? "?"} enrolled{m.roomCap ? ` · room seats ${m.roomCap}` : ""}</div>
        {m.together && <div className="text-violet-700 dark:text-violet-300">Taught together with other sections, as one class</div>}
      </div>
      {why && <p className="rounded-lg bg-muted/70 px-3 py-2"><span className="font-semibold">Why here:</span> {why}</p>}
      {onMove && m.needsTime && <Button size="sm" variant="outline" onClick={onMove}><MoveRight /> Move this class</Button>}
      {hard.length > 0 && (
        <div className="rounded-lg border border-red-600/20 bg-red-50 px-3 py-2 dark:bg-red-950/30">
          <p className="mb-1 flex items-center gap-1.5 font-medium text-red-800 dark:text-red-300"><AlertTriangle className="size-3.5" /> Problems</p>
          <ul className="list-disc pl-5">{hard.map((p, i) => <li key={i}>{ruleTitle(p.rule)}</li>)}</ul>
          <Link href={`/scheduling/issues?run=${runId}`} className="mt-1 inline-block text-xs underline">See the fixes in Schedule Checks</Link>
        </div>
      )}
    </aside>
  );
}

/** Classes in this view that need a time but have none, with the solver's reason, and how many there are in the whole timetable. */
function NotPlaced({ here, total, runId, onPick }: { here: Meeting[]; total: number; runId: number; onPick: (m: Meeting) => void }) {
  return (
    <aside className="rounded-2xl border bg-card p-4 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Not placed</h2>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", total ? "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300" : "bg-muted text-muted-foreground")}>{total}</span>
      </div>
      {total === 0 ? <p className="text-muted-foreground">Every class that needs a time has one.</p> : here.length === 0 ? (
        <p className="text-muted-foreground">None in this view.</p>
      ) : (
        <ul className="space-y-2">
          {here.slice(0, 5).map((m) => (
            <li key={m.id}>
              <button onClick={() => onPick(m)} className="text-left hover:underline"><span className="font-mono font-semibold">{sectionName(m.id)}</span></button>
              <div className="text-xs text-muted-foreground">{m.reason && !PLAIN_REASON.has(m.reason) ? m.reason : m.instructor ? "Needs a time" : "No time and no instructor (Staff TBD)"}</div>
            </li>
          ))}
          {here.length > 5 && <li className="text-xs text-muted-foreground">and {here.length - 5} more here</li>}
        </ul>
      )}
      {total > 0 && <Link href={`/scheduling/issues?run=${runId}`} className="mt-3 inline-block text-xs underline">See all {total} in Schedule Checks</Link>}
    </aside>
  );
}

function BlockView({ b, top, view, onPick, active }: { b: Block; top: number; view: View; onPick: (m: Meeting) => void; active: boolean }) {
  const m = b.members[0];
  const clash = b.members.some(hasClash);
  const together = b.members.length > 1;
  const width = 100 / b.lanes;
  const other = view === "room" ? m.instructor : view === "instructor" ? m.room : [m.room, m.instructor].filter(Boolean).join(" · ");
  const sub = cn("truncate", active ? "text-primary-foreground/80" : "opacity-75");
  const where = m.room ? [m.room, m.building && `${m.building} building`].filter(Boolean).join(" · ") : m.mode === "ONLINE_LIVE" ? "Online, live" : m.mode === "ONLINE_ASYNC" ? "Online" : "No room assigned";
  return (
    <Tooltip>
    <TooltipTrigger delay={150} render={<button onClick={() => onPick(m)} aria-label={`${b.members.map((x) => `${sectionName(x.id)} ${x.title}`).join(", ")}. ${where}`} />}
      className={cn("absolute overflow-hidden rounded-[5px] border px-1 py-0.5 text-left text-[10px] leading-[1.2] shadow-sm transition-colors",
        active ? "border-primary bg-primary text-primary-foreground"
          : together ? "border-dashed border-violet-400 bg-violet-50 text-violet-900 hover:bg-violet-100 dark:bg-violet-950/40 dark:text-violet-200"
            : cn("border-indigo-200 bg-indigo-50 text-indigo-950 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100", m.half && "bg-indigo-50/60"),
        clash && "border-2 border-red-600")}
      style={{ top: (b.start - top) * PX, height: Math.max(16, (b.end - b.start) * PX - 1), left: `calc(${b.lane * width}% + 1px)`, width: `calc(${width}% - 2px)` }}>
      <div className="truncate font-mono font-semibold">{sectionName(m.id)}{together ? ` ×${b.members.length}` : ""}</div>
      <div className={sub}>{together ? "Taught together · " : ""}{hhmm(b.start)}–{hhmm(b.end)}{m.half ? ` · ${m.half === "first" ? "1st" : "2nd"} 8 wks` : ""}</div>
      {other && <div className={sub}>{other}</div>}
    </TooltipTrigger>
    {/* a small label outside the block: the room and its building */}
    <TooltipContent side="top" className="px-2 py-1 text-[11px]">{where}</TooltipContent>
    </Tooltip>
  );
}

function Legend() {
  const dot = "inline-block size-3 rounded-sm border";
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5"><span className={cn(dot, "border-indigo-200 bg-indigo-50")} />Section</span>
      <span className="flex items-center gap-1.5"><span className={cn(dot, "border-primary bg-primary")} />Selected</span>
      <span className="flex items-center gap-1.5"><span className={cn(dot, "border-dashed border-violet-400 bg-violet-50")} />Taught together (one class, several codes)</span>
      <span className="flex items-center gap-1.5"><span className={cn(dot, "border-2 border-red-600 bg-indigo-50")} />Real clash</span>
    </div>
  );
}

export function SchedulingTimetableView(props: Props) {
  const ok = props.state === "ok";
  const [view, setView] = useState<View>(ok ? props.view : "room");
  const [choice, setChoice] = useState<string | null>(ok ? props.choice : null);
  const [picked, setPicked] = useState<Meeting | null>(null);
  const [moving, setMoving] = useState<Meeting | null>(null);
  const [weekN, setWeekN] = useState<number | null>(null);   // null = the whole term (NU-119)

  const rows = useMemo(() => (ok ? props.rows : []), [ok, props]);
  const groups = useMemo(() => (ok ? props.groups : {}), [ok, props]);
  const opts = useMemo(() => options(rows.filter((r) => r.days), view, groups), [rows, view, groups]);
  const key = choice && opts.some((o) => o.value === choice) ? choice : opts[0]?.value ?? null;   // first in the list until one is chosen
  const weeks = useMemo(() => termWeeks(rows), [rows]);
  const week = weeks.find((w) => w.n === weekN) ?? null;
  const shown = useMemo(() => {
    const all = key ? pick(rows, view, key, groups) : [];
    return week ? inWeek(all, week.monday) : all;   // one week: only the classes, and days, that meet in it
  }, [rows, view, key, groups, week]);
  const blocks = useMemo(() => layout(shown), [shown]);
  const choicesFor = useCallback((v: View) => options(rows.filter((r) => r.days), v, groups), [rows, groups]);

  if (props.state !== "ok") {
    const text = { off: "The Scheduler isn't connected.", error: "Couldn't reach the Scheduler. Try again in a moment.", empty: "No timetable yet." }[props.state];
    return <div className="mx-auto flex w-full max-w-6xl flex-col gap-6"><Title /><p className="rounded-2xl border bg-card px-6 py-10 text-center text-sm text-muted-foreground">{text}</p></div>;
  }
  const { runs, run } = props;

  const remember = (v: View, k: string | null) => {
    const q = new URLSearchParams({ run: String(run.id), view: v, ...(k ? { key: k } : {}) });
    window.history.replaceState(null, "", `/scheduling/timetable?${q}`);
  };
  const [lo, hi] = hours(blocks);
  const days = DAYS;   // Monday to Sunday, always (NU-120)
  const unplaced = shown.filter((m) => !m.days && m.needsTime);
  const noTime = shown.filter((m) => !m.days && !m.needsTime);   // online on their own time, arranged
  const unplacedAll = rows.filter((m) => !m.days && m.needsTime).length;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1"><Title latest={latestDrafts(runs).has(run.id)} /></div>
        <SemesterPicker semesters={props.semesters} current={run.term} href={(id) => `/scheduling/timetable?term=${id}&view=${view}`} />
        <RunPicker runs={runs} run={run} href={(id) => `/scheduling/timetable?run=${id}&view=${view}${key ? `&key=${encodeURIComponent(key)}` : ""}`} />
        <ExportMenu runId={run.id} view={view} choice={key} choiceLabel={opts.find((o) => o.value === key)?.label ?? null} choices={choicesFor} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SegmentedTabs label="Look at it by" items={VIEWS} value={view} onChange={(v) => { setView(v as View); setChoice(null); setPicked(null); remember(v as View, null); }} />
        <select aria-label={`Choose a ${view}`} value={key ?? ""} onChange={(e) => { setChoice(e.target.value); setPicked(null); remember(view, e.target.value); }}
          className="h-9 min-w-64 rounded-lg border bg-card px-3 text-sm">
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}{o.detail ? ` · ${o.detail}` : ""} ({o.count} {o.count === 1 ? "class" : "classes"})</option>)}
        </select>
        {weeks.length > 0 && (
          <div className="flex items-center gap-1" role="group" aria-label="Week">
            <button aria-label="Previous week" disabled={!week || week.n === 1} onClick={() => { setWeekN(week!.n - 1); setPicked(null); }}
              className="inline-flex size-9 items-center justify-center rounded-lg border bg-card hover:bg-muted disabled:opacity-40"><ChevronLeft className="size-4" /></button>
            <select aria-label="Week" value={weekN ?? ""} onChange={(e) => { setWeekN(e.target.value ? Number(e.target.value) : null); setPicked(null); }}
              className="h-9 min-w-56 rounded-lg border bg-card px-3 text-sm">
              <option value="">Whole term (every week)</option>
              {weeks.map((w) => <option key={w.n} value={w.n}>{w.label}</option>)}
            </select>
            <button aria-label="Next week" disabled={!!week && week.n === weeks.length} onClick={() => { setWeekN(week ? week.n + 1 : 1); setPicked(null); }}
              className="inline-flex size-9 items-center justify-center rounded-lg border bg-card hover:bg-muted disabled:opacity-40"><ChevronRight className="size-4" /></button>
          </div>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="overflow-x-auto rounded-2xl border bg-card">
          {blocks.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nothing here meets at a set time.</p>
          ) : (
            <div className="grid min-w-[720px]" style={{ gridTemplateColumns: `3.25rem repeat(${days.length}, minmax(0, 1fr))` }}>
              <div className="border-b" />
              {days.map((d) => (
                <div key={d} className="border-b border-l px-1 py-1.5 text-center text-xs font-medium text-muted-foreground">
                  {DAY_NAME[d]}{week && <span className="ml-1 font-normal">{dayLabel(week.monday, d)}</span>}
                </div>
              ))}
              <div className="relative" style={{ height: (hi - lo) * PX }}>
                {Array.from({ length: (hi - lo) / 60 }, (_, i) => (
                  // every hour is labelled, the first too (so 8:00am is always there to read), NU-120
                  <div key={i} className={cn("absolute right-1.5 text-[10px] text-muted-foreground", i ? "-translate-y-1/2" : "translate-y-0.5", lo + i * 60 === 480 && "font-semibold text-foreground")} style={{ top: i * 60 * PX }}>{time12(`${String((lo + i * 60) / 60).padStart(2, "0")}:00`)}</div>
                ))}
              </div>
              {days.map((d) => (
                <div key={d} className="relative border-l" style={{ height: (hi - lo) * PX }}>
                  {Array.from({ length: (hi - lo) / 60 }, (_, i) => <div key={i} className="absolute inset-x-0 border-t border-dashed border-border/60" style={{ top: i * 60 * PX }} />)}
                  {blocks.filter((b) => b.day === d).map((b) => (
                    <BlockView key={b.key} b={b} top={lo} view={view} onPick={setPicked} active={!!picked && b.members.some((x) => x.id === picked.id)} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-4">
          <Details m={picked} runId={run.id} onClose={() => setPicked(null)} onMove={props.canMove && picked ? () => setMoving(picked) : undefined} />
          <NotPlaced here={unplaced} total={unplacedAll} runId={run.id} onPick={setPicked} />
          {noTime.length > 0 && (
            <aside className="rounded-2xl border bg-card p-4 text-sm">
              <h2 className="font-semibold">No set time <span className="font-normal text-muted-foreground">({noTime.length})</span></h2>
              <p className="mb-2 text-xs text-muted-foreground">Online on their own time, or a flexible schedule set with the instructor (internships, applied lessons, clinicals). Not a problem.</p>
              <ul className="flex flex-wrap gap-1.5">
                {noTime.slice(0, 30).map((m) => (
                  <li key={m.id}><button onClick={() => setPicked(m)} className="rounded-md border px-1.5 py-0.5 font-mono text-xs hover:bg-muted">{sectionName(m.id)}</button></li>
                ))}
                {noTime.length > 30 && <li className="text-xs text-muted-foreground">and {noTime.length - 30} more</li>}
              </ul>
            </aside>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Legend />
        <p className="text-xs text-muted-foreground">{props.canMove ? "To change a class, click it and choose Move this class, or use the fixes in " : "To change a class, use its fixes in "}<Link href={`/scheduling/issues?run=${run.id}`} className="underline">Schedule Checks</Link>.</p>
      </div>
      {props.canMove && <MoveClassDialog key={moving?.id ?? "none"} runId={run.id} sectionId={moving?.id ?? null} title={moving?.title ?? ""} onClose={() => setMoving(null)} />}
    </div>
  );
}

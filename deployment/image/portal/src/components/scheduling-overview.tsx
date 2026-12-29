"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PieChart,
  ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronRight, CircleAlert, Database, DoorClosed, Flag, Layers,
  ShieldCheck, TrendingUp, UserX, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Donut, HealthTrend, MiniRing, Ring, VIZ } from "@/components/scheduling-charts";
import { ImportTermButton } from "@/components/scheduling-import";
import { PlanNextTermButton } from "@/components/scheduling-rollover";
import { IconBadge, Panel, SHADOW, TONE } from "@/components/scheduling-ui";
import type { Run, Semester, TermSummary } from "@/lib/course-scheduling";
import { SemesterPicker } from "@/components/scheduling-semester-picker";
import { health } from "@/lib/scheduling-health";
import { LatestTag } from "@/components/scheduling-run-picker";
import { latestDrafts, madeWhen } from "@/lib/scheduling-runs";
import { cn } from "@/lib/utils";

type Props = (
  | { state: "off" | "error" }
  | { state: "empty"; semesters: Semester[]; allRuns: Run[] }
  | { state: "no-file"; term: string; semesters: Semester[]; allRuns: Run[] }
  | { state: "ok"; runs: Run[]; allRuns: Run[]; summary: TermSummary; semesters: Semester[] }
) & { canManage: boolean };

const termHref = (id: string) => `/scheduling/overview?term=${id}`;

/* The draft marked final, per term, kept in this browser until Review and approve (screen 9) saves it for everyone. */
const finalKey = (term: string) => `scheduling-final-${term}`;
const listeners = new Set<() => void>();
function useFinal(term: string): [number | null, (id: number | null) => void] {
  const v = useSyncExternalStore(
    (cb) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; },
    () => window.localStorage.getItem(finalKey(term)),
    () => null,
  );
  const set = (id: number | null) => {
    if (id === null) window.localStorage.removeItem(finalKey(term)); else window.localStorage.setItem(finalKey(term), String(id));
    // the Timetable page opens on the approved draft, so the server needs to know it too (NU-118)
    document.cookie = `${finalKey(term)}=${id ?? ""}; path=/; max-age=${id === null ? 0 : 31536000}; samesite=lax`;
    listeners.forEach((l) => l());
  };
  return [v ? Number(v) : null, set];
}

function status(r: Run, final: number | null): { text: string; tone: string } {
  if (r.id === final) return { text: "Final", tone: TONE.green };
  if (r.original) return { text: "As the university ran it", tone: TONE.grey };
  if (!r.checked) return { text: "Not checked", tone: TONE.grey };
  if (r.clashes > 0) return { text: `${r.clashes} clash${r.clashes === 1 ? "" : "es"}`, tone: TONE.red };
  return { text: "Ready to review", tone: TONE.blue };
}

/* ---------- building blocks ---------- */

const GRADE = { Healthy: TONE.green, "Needs work": TONE.amber, Poor: TONE.red } as const;
const GRADE_COLOR = { Healthy: "#16a34a", "Needs work": "#d97706", Poor: "#dc2626" } as const;

/** Where a term starts: Newman's own file ("Original") or a timetable carried over from an earlier term ("Rollover"). */
const startWord = (r: Run) => (r.label.startsWith("Original Rollover") ? "Rollover" : "Original");

/** "Fixed draft 3 (Fall 2026)" -> "Fixed draft 3": the term is already in the page header. */
const shortName = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, "");

function Delta({ n, suffix }: { n: number; suffix: string }) {
  if (n === 0) return <span className="text-xs text-muted-foreground">no change {suffix}</span>;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", n > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
      {n > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{n > 0 ? "+" : ""}{n} {suffix}
    </span>
  );
}

/* ---------- page ---------- */

export function SchedulingOverview(props: Props) {
  if (props.state !== "ok") {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <header className="flex flex-wrap items-end gap-4">
          <div className="mr-auto">
            <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          </div>
          {props.state === "no-file" && <TermActions semesters={props.semesters} term={props.term} runs={props.allRuns} canManage={props.canManage} />}
        </header>
        {props.state === "no-file" ? (
          <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
            <Layers className="size-4 shrink-0" />
            <span><span className="font-medium text-foreground">{props.semesters.find((x) => x.id === props.term)?.name ?? props.term} has no term file yet.</span>
              {props.canManage ? " Import its file, or use Plan next term to start it from an earlier timetable." : " An Admin can import its file or plan it from an earlier term."}</span>
          </p>
        ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-muted"><Layers className="size-5 text-muted-foreground" /></span>
          <p className="font-medium">{props.state === "off" ? "The Scheduler is not connected." : props.state === "empty" ? "No term is loaded yet."
            : "The Scheduler could not be reached. Try again in a moment."}</p>
          {props.state === "empty" && <p className="max-w-sm text-sm text-muted-foreground">Plan it from an earlier term&apos;s timetable, or import the term&apos;s section list. You&apos;ll see what it contains before anything is saved.</p>}
          {props.state === "empty" && props.canManage && (
            <div className="flex flex-wrap justify-center gap-2">
              <ImportTermButton semesters={props.semesters} />
              {props.allRuns.length > 0 && <PlanNextTermButton semesters={props.semesters} runs={props.allRuns} />}
            </div>
          )}
        </div>
        )}
      </div>
    );
  }
  return <Dashboard runs={props.runs} allRuns={props.allRuns} t={props.summary} semesters={props.semesters} canManage={props.canManage} />;
}

/** A summary tile that opens the page behind it. */
/** The Dashboard's header actions: the term and its Import side by side (both act on the selected term), then Plan next term (NU-87). */
function TermActions({ semesters, term, runs, canManage }: { semesters: Semester[]; term: string; runs: Run[]; canManage: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SemesterPicker semesters={semesters} current={term} href={termHref} />
      {canManage && <ImportTermButton label="Import term file" semesters={semesters} term={term} />}
      {canManage && runs.length > 0 && <><span aria-hidden className="mx-1 hidden h-6 w-px bg-border sm:block" /><PlanNextTermButton semesters={semesters} runs={runs} term={term} /></>}
    </div>
  );
}

function Tile({ href, icon: Icon, label, value, sub, tone, badge }: { href: string; icon: LucideIcon; label: string; value: React.ReactNode; sub: React.ReactNode; tone?: string; badge?: React.ReactNode }) {
  return (
    <Link href={href} className={cn("group flex flex-col rounded-2xl border bg-card p-4 transition hover:-translate-y-0.5 hover:border-[var(--s1)]/40", SHADOW)}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <IconBadge icon={Icon} />
        {label}
        <span className="ml-auto flex items-center gap-1.5">{badge}<ArrowUpRight className="size-4 opacity-0 transition group-hover:opacity-100" /></span>
      </div>
      <div className={cn("mt-3 text-2xl font-semibold tracking-tight tabular-nums", tone)}>{value}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>
    </Link>
  );
}

function Dashboard({ runs, allRuns, t, semesters, canManage }: { runs: Run[]; allRuns: Run[]; t: TermSummary; semesters: Semester[]; canManage: boolean }) {
  const router = useRouter();
  const [final, setFinal] = useFinal(t.term);

  const sec = t.sections;
  const original = runs.find((r) => r.id === t.imports[0]?.runId) ?? runs.find((r) => r.original);
  const drafts = runs.filter((r) => !r.original);
  const best = [...drafts].sort((a, b) => a.clashes - b.clashes || b.id - a.id)[0];
  const finalRun = runs.find((r) => r.id === final);
  const lead = finalRun ?? best ?? original ?? runs[0]!;        // the timetable the dashboard speaks for
  const scores = useMemo(() => new Map(runs.map((r) => [r.id, health(r, sec.offered)])), [runs, sec.offered]);
  const lh = scores.get(lead.id)!, oh = original ? scores.get(original.id)! : null;
  const newest = latestDrafts(runs);

  const trend = [...(original ? [original] : []), ...[...drafts].sort((a, b) => a.id - b.id)]
    .map((r, i) => ({ id: r.id, label: shortName(r.label), short: r.original ? startWord(r) : `Draft ${i}`, n: scores.get(r.id)!.score }));

  const steps = [
    { label: "Term data", done: true },
    { label: "Draft built", done: drafts.length > 0 },
    { label: "Clashes fixed", done: !!best && best.clashes === 0 },
    { label: "Approved", done: !!finalRun },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = !drafts.length ? { text: "Build the first draft", href: `/scheduling/issues?run=${original?.id ?? ""}` }
    : best!.clashes > 0 ? { text: `Fix ${best!.clashes} clash${best!.clashes === 1 ? "" : "es"}`, href: `/scheduling/issues?run=${best!.id}` }
    : !finalRun ? { text: `Review ${shortName(best!.label)}`, href: `/scheduling/timetable?run=${best!.id}` } : null;

  // what needs a person, each with the page that sorts it out
  const todo: { icon: LucideIcon; text: string; href: string; tone: "red" | "amber" }[] = [
    ...(lead.clashes ? [{ icon: CircleAlert, text: `${lead.clashes} clash${lead.clashes === 1 ? "" : "es"} in ${shortName(lead.label)}`, href: `/scheduling/issues?run=${lead.id}`, tone: "red" as const }] : []),
    ...(t.missing.instructor ? [{ icon: UserX, text: `${t.missing.instructor} classes have no instructor`, href: `/scheduling/term?term=${t.term}&tab=classes`, tone: "red" as const }] : []),
    ...(t.missing.room ? [{ icon: DoorClosed, text: `${t.missing.room} classes have no room`, href: `/scheduling/term?term=${t.term}&tab=classes`, tone: "red" as const }] : []),
  ];

  return (
    <div className={cn("mx-auto flex w-full max-w-6xl flex-col gap-5", VIZ)}>
      <header className="flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
        </div>
        <TermActions semesters={semesters} term={t.term} runs={allRuns} canManage={canManage} />
      </header>

      {/* each tile opens its page */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile href={`/scheduling/term?term=${t.term}`} icon={Database} label="Term data" value={`${sec.offered} classes`}
          sub={t.missing.instructor ? `${t.missing.instructor} unassigned · need an instructor` : "Every class has an instructor"} />
        <Tile href={`/scheduling/issues?run=${lead.id}`} icon={Wrench} label="Schedule Checks" value={lead.clashes ? `${lead.clashes} clashes` : "No clashes"}
          tone={lead.clashes ? "text-red-700 dark:text-red-400" : undefined} sub={original && lead.id !== original.id ? `Down from ${original.clashes} in the ${startWord(original).toLowerCase()}` : `In the ${startWord(original ?? lead).toLowerCase()} timetable`} />
        <Tile href={`/scheduling/timetable?run=${lead.id}`} icon={CalendarDays} label="Timetable" value={shortName(lead.label)} badge={newest.has(lead.id) && <LatestTag />}
          sub={finalRun ? "Marked final" : "The best draft so far"} />
      </div>

      {/* health: the dashboard's only charts */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[17rem_1fr_21rem]">
        <Panel icon={ShieldCheck} title="Timetable health" sub={shortName(lead.label)} action={newest.has(lead.id) && <LatestTag />}>
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <Ring value={lh.score} of={100} color={GRADE_COLOR[lh.grade]}>
              <div>
                <div className="text-4xl font-semibold tracking-tight tabular-nums">{lh.score}</div>
                <div className="text-[11px] text-muted-foreground">out of 100</div>
              </div>
            </Ring>
            <div className="flex items-center gap-2">
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", GRADE[lh.grade])}>{lh.grade}</span>
              {oh && original && lead.id !== original.id && <Delta n={lh.score - oh.score} suffix={`vs ${startWord(original).toLowerCase()}`} />}
            </div>
          </div>
        </Panel>
        <Panel icon={TrendingUp} title="Health over drafts" sub="Each point is a timetable; click one to open it">
          <div className="flex flex-1 items-center">
            <HealthTrend points={trend} picked={lead.id} onPick={(id) => router.push(`/scheduling/timetable?run=${id}`)} />
          </div>
        </Panel>
        <Panel icon={PieChart} title="How classes are taught" sub={`${t.sections.offered} classes this term`} className="md:col-span-2 xl:col-span-1"
          action={<Link href={`/scheduling/term?term=${t.term}#browse`} className="text-xs text-muted-foreground hover:text-foreground hover:underline">See all</Link>}
         >
          <div className="flex min-w-0 flex-1 items-center">
            <Donut total={t.sections.offered} label="classes" parts={[
              { label: "In person", n: t.sections.inPerson },
              { label: "Online", n: t.sections.online + t.sections.onlineLive },
              { label: "Flexible schedule", n: t.sections.arranged },
            ].filter((p) => p.n > 0)} />
          </div>
        </Panel>
      </div>

      {/* where the term stands, and the one thing to do next */}
      <section className={cn("flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border bg-card px-5 py-3.5", SHADOW)}>
        <div className="flex min-w-72 flex-1 items-center gap-3">
          {steps.map((s, i) => (
            <div key={s.label} className="flex flex-1 flex-col gap-1.5">
              <div className={cn("h-1.5 rounded-full", s.done ? "bg-emerald-500" : i === doneCount ? "bg-[var(--s1)]/30" : "bg-muted")} />
              <span className={cn("flex items-center gap-1 text-xs", s.done ? "text-foreground" : "text-muted-foreground")}>{s.done && <Check className="size-3 text-emerald-600" />}{s.label}</span>
            </div>
          ))}
        </div>
        {next && <Button size="sm" render={<Link href={next.href} />}>{next.text} <ArrowRight /></Button>}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Panel icon={Layers} title="Timetables" sub="Open one to see its week, or its schedule checks">
          <ul className="-mx-2">
            {[...runs].sort((a, b) => b.id - a.id).map((r) => {
              const s = status(r, final), h = scores.get(r.id)!;
              return (
                <li key={r.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-muted/60">
                  <MiniRing value={h.score} color={GRADE_COLOR[h.grade]} />
                  <Link href={`/scheduling/timetable?run=${r.id}`} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium group-hover:underline">{shortName(r.label)}</span>
                    <span className="block text-xs text-muted-foreground">{madeWhen(r.createdAt)}</span>
                  </Link>
                  <span className="flex w-14 justify-end">{newest.has(r.id) && <LatestTag />}</span>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", s.tone)}>{r.original ? startWord(r) : s.text}</span>
                  <span className="flex items-center gap-1">
                    <Button size="xs" variant="ghost" render={<Link href={`/scheduling/issues?run=${r.id}`} />}>Checks</Button>
                    {!r.original && r.clashes === 0 && (final === r.id
                      ? <Button size="xs" variant="ghost" onClick={() => setFinal(null)} title="Unmark final"><Flag className="fill-current" /></Button>
                      : <Button size="xs" variant="ghost" onClick={() => setFinal(r.id)} title="Mark as final"><Flag /></Button>)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel icon={CircleAlert} title="Needs attention" sub={todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} to sort out` : "Nothing right now"}>
            {todo.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400"><Check className="size-4" /> All clear.</p>
            ) : (
              <ul className="-mx-2 flex flex-col">
                {todo.map((x) => (
                  <li key={x.text}>
                    <Link href={x.href} className="group flex items-center gap-3 rounded-xl px-2 py-2.5 text-sm transition hover:bg-muted/60">
                      <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", x.tone === "red" ? "bg-red-500/10 text-red-600 dark:text-red-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
                        <x.icon className="size-3.5" />
                      </span>
                      <span className="flex-1">{x.text}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </Panel>

      </div>
    </div>
  );
}

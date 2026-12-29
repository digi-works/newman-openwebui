"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SemesterPicker } from "@/components/scheduling-semester-picker";
import type { Run, Semester } from "@/lib/course-scheduling";
import type { RolledOver, RolloverPlan, RolloverPreview } from "@/lib/scheduler-api";
import { sectionName } from "@/lib/scheduling-issues";
import { defaultSource, defaultTarget, plannable, shiftText } from "@/lib/scheduling-rollover";
import { termName } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

const DEFAULT_PLAN: RolloverPlan = { keep: true, student_clashes: true, preferences: true, low_enrolment: 5 };
const OPTIONS: { key: Exclude<keyof RolloverPlan, "low_enrolment">; label: string; hint: string }[] = [
  { key: "keep", label: "Keep times and rooms", hint: "Move as few classes as possible. Off: build the week again from scratch (instructors stay)." },
  { key: "student_clashes", label: "Keep students' required courses apart", hint: "A program's required courses with one section each don't overlap." },
  { key: "preferences", label: "Use instructors' preferred times", hint: "Where an instructor has said when they like to teach." },
];

async function post(body: unknown) {
  const res = await fetch("/api/scheduling/rollover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const out = res ? await res.json().catch(() => ({})) : {};
  return res?.ok ? { ok: true as const, out } : { ok: false as const, error: (out.error as string) ?? "That did not work." };
}

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * Plan next term: carry a timetable into a term that has none yet (a rollover), then let the scheduler make the first draft.
 * One dialog: the term, the timetable to start from and how to fix it; what carries over is shown as soon as they are chosen.
 */
export function PlanNextTermButton({ semesters, runs, term }: { semesters: Semester[]; runs: Run[]; term?: string }) {
  const router = useRouter();
  const open_ = plannable(semesters);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [from, setFrom] = useState<number | null>(null);
  const [plan, setPlan] = useState<RolloverPlan>(DEFAULT_PLAN);
  const [preview, setPreview] = useState<{ key: string; p?: RolloverPreview; error?: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RolledOver | null>(null);

  const sources = useMemo(() => runs.filter((r) => !target || r.term !== target).sort((a, b) => b.term.localeCompare(a.term) || b.id - a.id), [runs, target]);
  const key = `${target}|${from}|${plan.low_enrolment}`;
  const p = preview?.key === key ? preview.p : undefined;
  const checking = !!target && !!from && preview?.key !== key;

  // what carries over, as soon as the term and the timetable are chosen (nothing is saved)
  useEffect(() => {
    if (!open || !target || !from) return;
    let live = true;
    const t = setTimeout(() => {
      void post({ fromRun: from, term: target, plan, mode: "preview" }).then((r) => {
        if (live) setPreview(r.ok ? { key, p: r.out as RolloverPreview } : { key, error: r.error });
      });
    }, 250);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds what the preview depends on
  }, [open, key]);

  function reset() {
    const t = defaultTarget(semesters, term);
    setTarget(t); setFrom(t ? defaultSource(runs, t) : null); setPlan(DEFAULT_PLAN);
    setPreview(null); setError(null); setDone(null); setWorking(false);
  }

  async function start() {
    if (!target || !from) return;
    setWorking(true); setError(null);
    const r = await post({ fromRun: from, term: target, plan, mode: "start" });
    setWorking(false);
    if (!r.ok) { setError(r.error); return; }
    const out = r.out as RolledOver;
    setDone(out);
    document.cookie = `scheduling_term=${out.term}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  const chosen = runs.find((r) => r.id === from);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (working) return; setOpen(o); if (o) reset(); }}>
      {/* compact, with what it does on hover (NU-88) */}
      <Tooltip>
        <TooltipTrigger delay={200} render={<DialogTrigger render={<Button variant="outline" className="h-9" />} />}><CalendarPlus /> Plan next term</TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-64 px-2.5 py-1.5 text-xs">Start a later term from one of this term&apos;s timetables. The Scheduler makes the first draft; nothing in this term changes.</TooltipContent>
      </Tooltip>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Plan next term</DialogTitle>
          <DialogDescription>Roll a timetable over into a new term. The scheduler makes the first draft and shows what is left to fix. Nothing of the old term changes.</DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="space-y-3">
            <p className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <Check className="mt-0.5 size-4 shrink-0" />
              <span>
                {done.term_name} is ready: {done.sections} classes rolled over.
                {done.draft_run && done.summary ? ` The first draft has ${done.summary.real_clashes} real clash${done.summary.real_clashes === 1 ? "" : "es"} and ${done.summary.gaps} gaps to fill.` : " The scheduler couldn't make a draft; fix the problems in the rollover itself in Schedule Checks."}
              </span>
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setOpen(false); router.push(`/scheduling/overview?term=${done.term}`); }}>Open the Dashboard</Button>
              <Button onClick={() => { setOpen(false); router.push(`/scheduling/issues?run=${done.draft_run ?? done.start_run}`); }}>Open Schedule Checks</Button>
            </DialogFooter>
          </div>
        ) : open_.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every term in the calendar already has a timetable. Import a term file instead.</p>
        ) : (
          <div className="space-y-4">
            <section className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Term to plan</p>
                {target && <SemesterPicker semesters={open_} current={target} className="h-10 w-full"
                  onChange={(t) => { setTarget(t); setFrom(defaultSource(runs, t)); }} />}
              </div>
              <label className="space-y-1.5">
                <span className="block text-sm font-medium">Start from</span>
                <select value={from ?? ""} onChange={(e) => setFrom(Number(e.target.value) || null)} autoComplete="off"
                  className="h-10 w-full rounded-lg border bg-card px-3 text-sm">
                  {!from && <option value="">Choose a timetable</option>}
                  {[...new Set(sources.map((r) => r.term))].map((t) => (
                    <optgroup key={t} label={termName(t)}>
                      {sources.filter((r) => r.term === t).map((r) => <option key={r.id} value={r.id}>{r.label.replace(/\s*\([^)]*\)\s*$/, "")}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
            </section>

            <section className="space-y-2">
              <p className="text-sm font-medium">How the first draft is made</p>
              <div className="divide-y rounded-xl border">
                {OPTIONS.map((o) => (
                  <label key={o.key} className="flex cursor-pointer items-start gap-3 px-3 py-2.5">
                    <input type="checkbox" checked={plan[o.key]} onChange={(e) => setPlan({ ...plan, [o.key]: e.target.checked })}
                      className="mt-0.5 size-4 accent-foreground" />
                    <span><span className="block text-sm">{o.label}</span><span className="block text-xs text-muted-foreground">{o.hint}</span></span>
                  </label>
                ))}
                <label className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex-1">
                    <span className="block text-sm">List classes with few students</span>
                    <span className="block text-xs text-muted-foreground">To consider cancelling. Nothing is cancelled for you.</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-sm text-muted-foreground">under
                    <input type="number" min={0} max={100} value={plan.low_enrolment} onChange={(e) => setPlan({ ...plan, low_enrolment: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                      className="h-8 w-16 rounded-md border bg-card px-2 text-right tabular-nums text-foreground" aria-label="Fewer students than" />
                  </span>
                </label>
              </div>
            </section>

            <section aria-live="polite" className="rounded-xl bg-muted/50 px-4 py-3 text-sm">
              {!target || !from ? <p className="text-muted-foreground">Choose the term and the timetable to start from.</p>
                : checking ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Checking what carries over…</p>
                  : preview?.error ? <p className="text-destructive">{preview.error}</p>
                    : p ? (
                      <div className="space-y-2">
                        <p className="font-medium">{chosen?.label ?? "This timetable"} → {p.term_name}</p>
                        <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                          <li><span className="tabular-nums font-medium">{p.sections}</span> classes · <span className="tabular-nums">{p.timed}</span> at a set time</li>
                          <li><span className="tabular-nums font-medium">{p.instructors}</span> instructors · <span className="tabular-nums">{p.rooms}</span> rooms</li>
                          <li className="sm:col-span-2">Dates {shiftText(p.shift_days)}{p.first_day ? `; first class ${longDate(p.first_day)}` : ""}</li>
                          {p.staff_tbd > 0 && <li className="sm:col-span-2 text-red-800 dark:text-red-300">{p.staff_tbd} classes still need an instructor</li>}
                        </ul>
                        {p.low_enrolment.length > 0 && (
                          <details className="text-xs">
                            <summary className="cursor-pointer text-muted-foreground">{p.low_enrolment.length} classes at a set time have under {plan.low_enrolment} students</summary>
                            <p className="mt-1 leading-relaxed">{p.low_enrolment.slice(0, 40).map((x) => `${sectionName(x.section_id)} (${x.enrolled})`).join(", ")}{p.low_enrolment.length > 40 ? `, and ${p.low_enrolment.length - 40} more` : ""}</p>
                          </details>
                        )}
                        {p.full.length > 0 && <p className="text-xs text-muted-foreground">{p.full.length} classes fill their room: consider a bigger room or a second section.</p>}
                      </div>
                    ) : null}
            </section>

            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={working}>Cancel</Button>
              <Button onClick={() => void start()} disabled={!p || working} className={cn(working && "cursor-wait")}>
                {working ? <><Loader2 className="animate-spin" /> Rolling over, about a minute…</> : <><CalendarPlus /> Roll over</>}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

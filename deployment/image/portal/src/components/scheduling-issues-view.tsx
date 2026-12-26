"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon, BadgeCheck, CalendarClock, Check, CheckCircle2, ChevronDown, CircleDashed, DoorOpen, FlaskConical, Heart, Lightbulb, Loader2,
  type LucideIcon, Plus, Search, Sparkles, User, Users, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RunPicker } from "@/components/scheduling-run-picker";
import type { Run, SectionInfo } from "@/lib/course-scheduling";
import { combine, priorityClass, problemText, triedText } from "@/lib/scheduling-fix";
import { type Category, type Finding, type Fix, category, describe, fixesFor, group, sectionName, slotLabel } from "@/lib/scheduling-issues";
import { termName as termLabel } from "@/lib/timetable-export";
import { withDayNames } from "@/lib/timetable";
import { cn } from "@/lib/utils";
import { IconBadge, PageHeader, Panel, SHADOW } from "@/components/scheduling-ui";
import { MiniRing } from "@/components/scheduling-charts";
import { LatestTag } from "@/components/scheduling-run-picker";
import { health } from "@/lib/scheduling-health";
import { latestDrafts } from "@/lib/scheduling-runs";

type Props =
  | { state: "off" | "empty" | "error" }
  | { state: "ok"; runs: Run[]; run: Run; classes: number; findings: Finding[]; sections: Record<string, SectionInfo>; canGenerate?: boolean };

/** Each category's icon and a small status dot; the numbers themselves stay in the text colour. */
const CAT: Record<Category, { icon: LucideIcon; dot: string; empty: string }> = {
  clash: { icon: AlertOctagon, dot: "bg-red-500", empty: "No real clashes in this timetable." },
  missing: { icon: CircleDashed, dot: "bg-amber-500", empty: "Every class has an instructor, a room and a time." },
  review: { icon: UserMinus, dot: "bg-amber-500", empty: "Every class at a set time has at least a few students." },
  guessed: { icon: Sparkles, dot: "bg-[var(--s1)]", empty: "Nothing here rests on guessed data." },
  wish: { icon: Heart, dot: "bg-slate-400", empty: "No wishes left unmet." },
  practice: { icon: BadgeCheck, dot: "bg-emerald-500", empty: "Nothing to note." },
};

/** Builds a new draft from the timetable on screen with the solver, then opens it. The timetable on screen is not changed. */
function GenerateBar({ run }: { run: Run }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function go() {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/scheduling/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromRun: run.id }) }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) { setMsg({ ok: false, text: out.error ?? "That did not work." }); return; }
    const s = out.summary;
    setMsg({ ok: true, text: `A new draft is ready in ${out.seconds}s: ${s.real_clashes} real clashes, ${out.moved_time.length + out.moved_room.length} changes, ${out.unplaced.length} not placed.` });
    router.push(`/scheduling/issues?run=${out.run_id}`);
    router.refresh();
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border bg-card px-5 py-3.5", SHADOW)}>
      <IconBadge icon={Sparkles} />
      <p className="flex-1 text-sm">
        <span className="font-medium">Generate a draft</span>
        <span className="text-muted-foreground"> from {run.label}: the solver fixes clashes and changes as little as it can. This timetable stays as it is.</span>
      </p>
      <Button size="sm" variant="outline" onClick={() => void go()} disabled={busy}>{busy ? <><Loader2 className="animate-spin" /> Building, up to a minute</> : "Generate draft"}</Button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("basis-full text-sm", msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{msg.text}</p>}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader crumb={null} title="Issues" sub="Every problem in the timetable in plain words, with a checked fix where there is one." />
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-card px-6 py-14 text-center">
        <p className="font-medium">{title}</p>
        <p className="max-w-md text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

/** A problem's identity on the page: its rule and the classes in it. */
const findingKey = (f: Finding) => `${f.rule}:${f.sections.join(",")}`;

const named = (text: string) => withDayNames(text.replace(/\b\d{4}[A-Z]{2}-[A-Z]+\d+-\w+\b/g, sectionName));

/** One class in a problem, as a small card: code and title, then when, where and who. */
function SectionCard({ id, info, priority }: { id: string; info?: SectionInfo; priority?: boolean }) {
  const meta = info ? [
    { icon: CalendarClock, text: info.when ? slotLabel(info.when.days, info.when.start, info.when.end) : "No set time" },
    { icon: DoorOpen, text: info.room ?? "No room" },
    { icon: User, text: info.instructor ?? "No instructor", missing: !info.instructor },
    ...(info.enrolled != null ? [{ icon: Users, text: `${info.enrolled} enrolled` }] : []),
  ] : [];
  return (
    <div className={cn("rounded-xl border bg-background/60 px-3 py-2", priority && "border-foreground/70 bg-card ring-1 ring-foreground/70")}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-sm font-semibold">{sectionName(id)}</span>
        {info && <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{info.title}</span>}
        {priority && <span className="shrink-0 self-center rounded-full bg-foreground px-2 py-px text-[10px] font-medium text-background" title="More students: this class keeps its place; fixes move the smaller one first">Priority</span>}
      </div>
      {meta.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {meta.map((m) => <span key={m.text} className={cn("inline-flex items-center gap-1", "missing" in m && m.missing && "text-[#c2493f] dark:text-[#f4877f]")}><m.icon className="size-3" />{m.text}</span>)}
        </div>
      )}
      {info?.note && <p className="mt-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">Solver:</span> {named(info.note)}</p>}
    </div>
  );
}

/** The fixes picked to publish together, one per problem (by problem key). */
type Picks = Record<string, Fix>;

/**
 * One suggested fix: Try checks it alone against the whole timetable (saving nothing); Select adds it to the fixes to publish together.
 * A problem's fixes are alternatives, so selecting one replaces another picked for the same problem.
 */
function FixItem({ fix, run, canChange, picked, onPick }: { fix: Fix; run: Run; canChange: boolean; picked: boolean; onPick: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function tryIt() {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/scheduling/runs/${run.id}/fix`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "try", changes: fix.changes }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) {
      const added = Array.isArray(out.added) ? ` It would add ${out.added.map(problemText).join("; ")}.` : "";
      setMsg({ ok: false, text: withDayNames((out.error ?? "That did not work.") + added) });
      return;
    }
    setMsg({ ok: out.ok, text: withDayNames(triedText(out)) });
  }

  return (
    <li className={cn("-mx-2 space-y-1.5 rounded-lg px-2 py-2", picked && "bg-muted")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex-1 text-sm">{named(fix.text)}</span>
        {canChange && (
          <span className="flex gap-1.5">
            <Button size="xs" variant="outline" onClick={() => void tryIt()} disabled={busy} title="Check this fix alone against the whole timetable. Saves nothing.">
              {busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Try
            </Button>
            <Button size="xs" variant={picked ? "default" : "outline"} onClick={onPick} aria-pressed={picked}
              className={cn(picked && "border-foreground bg-foreground text-background hover:bg-foreground/90")}
              title={picked ? "Remove from the fixes to publish" : "Add to the fixes to publish together as one new draft"}>
              {picked ? <><Check /> Selected</> : <><Plus /> Select</>}
            </Button>
          </span>
        )}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("text-xs", msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{msg.text}</p>}
    </li>
  );
}

/** The picked fixes, pinned to the bottom: check them together, or publish them as one new draft. */
function PublishBar({ run, picks, onClear }: { run: Run; picks: Picks; onClear: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"try" | "apply" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const list = Object.values(picks);
  const set = combine(list);

  async function send(action: "try" | "apply") {
    if (set.clash) return;
    setBusy(action); setMsg(null);
    const res = await fetch(`/api/scheduling/runs/${run.id}/fix`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, changes: set.changes, reason: named(set.reason) }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (!res || !res.ok) {
      const added = Array.isArray(out.added) ? ` Together they would add ${out.added.map(problemText).join("; ")}.` : "";
      setMsg({ ok: false, text: withDayNames((out.error ?? "That did not work.") + added) });
      return;
    }
    if (action === "try") { setMsg({ ok: out.ok, text: withDayNames(triedText(out)) }); return; }
    setMsg({ ok: true, text: `Published as one new draft with ${out.summary.real_clashes} real clashes. Opening it…` });
    onClear();
    router.push(`/scheduling/issues?run=${out.run_id}`);
    router.refresh();
  }

  return (
    <div className="sticky bottom-4 z-20">
      <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border border-foreground/20 bg-card/95 px-5 py-3 backdrop-blur", SHADOW, "shadow-lg")}>
        <span className="grid size-7 place-items-center rounded-full bg-foreground text-xs font-semibold text-background tabular-nums">{list.length}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{list.length === 1 ? "1 fix selected" : `${list.length} fixes selected`}</p>
          <p className="text-xs text-muted-foreground">
            {set.clash ? <span className="text-destructive">Two picks move {sectionName(set.clash)}; keep one.</span>
              : `Published together as one new draft of ${run.label}. ${run.label} stays as it is.`}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onClear} disabled={!!busy}>Clear</Button>
        <Button size="sm" variant="outline" onClick={() => void send("try")} disabled={!!busy || !!set.clash} title="Check all the picked fixes together. Saves nothing.">
          {busy === "try" ? <Loader2 className="animate-spin" /> : <FlaskConical />} Check together
        </Button>
        <Button size="sm" onClick={() => void send("apply")} disabled={!!busy || !!set.clash} className="bg-foreground text-background hover:bg-foreground/90">
          {busy === "apply" ? <Loader2 className="animate-spin" /> : <Check />} Publish as new draft
        </Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={cn("basis-full text-sm", msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{msg.text}</p>}
      </div>
    </div>
  );
}

function FindingRow({ f, sections, run, canChange, pickedFix, onPick }: {
  f: Finding; sections: Record<string, SectionInfo>; run: Run; canChange: boolean; pickedFix?: Fix; onPick: (fix: Fix) => void;
}) {
  const shown = f.sections.slice(0, 6);
  const enrolled = (id: string) => sections[id]?.enrolled;
  const top = category(f) === "clash" ? priorityClass(f.sections, enrolled) : null;
  const { fixes, held } = fixesFor(f, enrolled);
  return (
    <li className="space-y-3 px-5 py-4">
      <p className="text-sm">{withDayNames(describe(f))}{f.basis === "estimated" && <span className="ml-2 rounded-full border px-2 py-px text-[11px] text-muted-foreground">Rests on estimated data</span>}</p>
      <div className="grid gap-2 md:grid-cols-2">
        {shown.map((id) => <SectionCard key={id} id={id} info={sections[id]} priority={id === top} />)}
      </div>
      {f.sections.length > shown.length && <p className="text-xs text-muted-foreground">and {f.sections.length - shown.length} more classes</p>}
      {held.length > 0 && (
        <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">
          {held.map(sectionName).join(", ")} {held.length === 1 ? "has" : "have"} few students, so {held.length === 1 ? "it isn't" : "they aren't"} moved automatically. Review {held.length === 1 ? "it" : "them"} under Needs review first.
        </p>
      )}
      {f.fixes.length === 0 && category(f) === "clash" && (
        <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">No safe fix found: every free option would cause another problem, so a person needs to decide.</p>
      )}
      {fixes.length > 0 && (
        <div className="rounded-xl border bg-muted/40 px-4 py-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Lightbulb className="size-3.5" /> Suggested fixes, checked against the whole timetable{canChange && fixes.length > 1 ? " · select one" : ""}</p>
          <ul className="space-y-0.5">{fixes.map((x, i) => <FixItem key={i} fix={x} run={run} canChange={canChange} picked={pickedFix === x} onPick={() => onPick(x)} />)}</ul>
        </div>
      )}
    </li>
  );
}

export function SchedulingIssuesView(props: Props) {
  const [tab, setTab] = useState<Category>("clash");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const [picks, setPicks] = useState<Picks>({});
  const ok = props.state === "ok";
  const groups = useMemo(() => (ok ? group(props.findings) : []), [ok, props]);

  if (props.state !== "ok") {
    const [title, body] = {
      off: ["Course scheduling isn't connected", "Set COURSE_SCHEDULING_DATABASE_URL to the course scheduler's database to see its checks here."],
      error: ["Couldn't reach the course scheduling data", "Try again in a moment. If it keeps happening, check COURSE_SCHEDULING_DATABASE_URL."],
      empty: ["No timetable yet", "Import the term's file on the Dashboard, then its checks show here."],
    }[props.state];
    return <Notice title={title}>{body}</Notice>;
  }

  const { runs, run, sections } = props;
  const current = groups.find((g) => g.value === tab)!;
  const needle = q.trim().toLowerCase();
  const matches = (f: Finding) => !needle || f.detail.toLowerCase().includes(needle) ||
    f.sections.some((id) => `${sectionName(id)} ${sections[id]?.title ?? ""} ${sections[id]?.room ?? ""} ${sections[id]?.instructor ?? ""}`.toLowerCase().includes(needle));
  const h = health(run, props.classes);
  const latest = latestDrafts(runs).has(run.id);
  const C = CAT[tab];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader crumb={<SemesterCrumbText term={run.term} />} title="Issues"
        sub={<span className="inline-flex items-center gap-2">Every problem in {run.label} in plain words, with a checked fix where there is one{latest && <LatestTag />}</span>}
        actions={<RunPicker runs={runs} run={run} href={(id) => `/scheduling/issues?run=${id}`} />} />

      {!run.checked ? (
        <p className="rounded-2xl border border-dashed bg-card px-5 py-12 text-center text-sm text-muted-foreground">This timetable hasn&apos;t been checked yet.</p>
      ) : (
        <>
          {/* health, then one card per kind of finding */}
          <div className="grid gap-3 lg:grid-cols-[15rem_1fr]">
            <div className={cn("flex items-center gap-4 rounded-2xl border bg-card p-4", SHADOW)}>
              <MiniRing value={h.score} color={h.grade === "Healthy" ? "#16a34a" : h.grade === "Needs work" ? "#d97706" : "#dc2626"} large />
              <div>
                <div className="text-xs text-muted-foreground">Timetable health</div>
                <div className="text-lg font-semibold">{h.grade}</div>
                <div className="text-xs text-muted-foreground">{h.score} out of 100</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {groups.map((g) => {
                const c = CAT[g.value];
                return (
                  <button key={g.value} onClick={() => { setTab(g.value); setQ(""); }} aria-pressed={tab === g.value}
                    className={cn("group flex flex-col rounded-2xl border bg-card p-4 text-left transition hover:-translate-y-0.5", SHADOW,
                      tab === g.value ? "border-foreground ring-1 ring-foreground" : "hover:border-foreground/30")}>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground"><c.icon className="size-3.5" />{g.label}</span>
                    <span className="mt-2 flex items-center gap-2 text-2xl font-semibold tabular-nums">
                      {g.count}{g.count > 0 && g.value !== "practice" && <span className={cn("size-2 rounded-full", c.dot)} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <Panel icon={C.icon} title={current.label} sub={current.blurb}
            action={<div className="relative w-56 max-w-full">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search" placeholder="Search class, room or instructor" className="h-8 pl-8 text-xs" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>}>
            {current.rules.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <CheckCircle2 className="size-8 text-emerald-500" />
                <p className="font-medium">{C.empty}</p>
              </div>
            ) : (
              <div className="-mx-5 -mb-5 divide-y border-t">
                {current.rules.map(({ rule, title, items }) => {
                  const list = items.filter(matches);
                  if (needle && list.length === 0) return null;
                  const isOpen = open[rule] ?? (tab === "clash" || tab === "missing" || tab === "review");
                  return (
                    <section key={rule}>
                      <button className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-muted/40" onClick={() => setOpen((o) => ({ ...o, [rule]: !isOpen }))} aria-expanded={isOpen}>
                        <span className={cn("size-2 shrink-0 rounded-full", C.dot)} />
                        <span className="text-sm font-medium">{title}</span>
                        <span className="rounded-full bg-muted px-2 py-px text-xs tabular-nums text-muted-foreground">{list.length}</span>
                        <ChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                      </button>
                      {isOpen && <ul className="divide-y border-t bg-muted/20">{list.map((f, i) => {
                        const k = findingKey(f);
                        return <FindingRow key={`${run.id}-${i}`} f={f} sections={sections} run={run} canChange={!!props.canGenerate} pickedFix={picks[k]}
                          onPick={(fix) => setPicks((p) => { const n = { ...p }; if (n[k] === fix) delete n[k]; else n[k] = fix; return n; })} />;
                      })}</ul>}
                    </section>
                  );
                })}
              </div>
            )}
          </Panel>

          {props.canGenerate && Object.keys(picks).length > 0 && <PublishBar run={run} picks={picks} onClear={() => setPicks({})} />}
          {props.canGenerate && <GenerateBar run={run} />}
          <p className="text-xs text-muted-foreground">Nothing on this page changes a timetable. Select the fixes you want, then publish them together as one new draft; the timetable they came from stays as it is.</p>
        </>
      )}
    </div>
  );
}

/** The semester name inside the page's breadcrumb. */
const SemesterCrumbText = ({ term }: { term: string }) => <span className="text-foreground">{termLabel(term)}</span>;

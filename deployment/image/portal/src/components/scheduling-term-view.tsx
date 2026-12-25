"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, FileSpreadsheet, Table2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VIZ } from "@/components/scheduling-charts";
import { ImportTermButton } from "@/components/scheduling-import";
import { type Tab, TermBrowse } from "@/components/scheduling-term-browse";
import { PageHeader, Panel, SHADOW } from "@/components/scheduling-ui";
import { campusTime } from "@/lib/campus-time";
import type { Semester, termData, TermSummary } from "@/lib/course-scheduling";
import { HOW_LABEL, howOf, instructorCounts } from "@/lib/term-data";
import { termName } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

type Props = ({ state: "off" | "error" } | { state: "empty"; semesters: Semester[] } | { state: "ok"; summary: TermSummary; semesters: Semester[]; data: Awaited<ReturnType<typeof termData>> })
  & { canImport: boolean; tab: Tab };

const when = (iso: string) => campusTime(iso, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });


export function SchedulingTermView(props: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(props.tab);
  const [focus, setFocus] = useState<"unassigned" | undefined>();
  const [focusKey, setFocusKey] = useState(0);
  // the Unassigned box opens Classes filtered to the classes that still need an instructor
  const showUnassigned = () => {
    setTab("classes"); setFocus("unassigned"); setFocusKey((k) => k + 1);
    document.getElementById("browse")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const ok = props.state === "ok" ? props : null;

  const header = (
    <PageHeader
      crumb={ok && ok.summary.terms.length > 1 ? (
        <select aria-label="Term" value={ok.summary.term} onChange={(e) => router.push(`/scheduling/term?term=${encodeURIComponent(e.target.value)}`)}
          className="rounded-md bg-transparent font-medium tracking-wide text-foreground uppercase outline-none hover:bg-muted">
          {ok.summary.terms.map((t) => <option key={t} value={t}>{termName(t)}</option>)}
        </select>
      ) : <span className="text-foreground">{ok ? termName(ok.summary.term) : "Term"}</span>}
      title="Term data"
      sub={ok ? <>{ok.summary.imports[0]!.file?.startsWith("Rolled over") ? <span className="font-medium text-foreground">{ok.summary.imports[0]!.file}</span>
        : <>From <span className="font-medium text-foreground">{ok.summary.imports[0]!.file ?? "the university's file"}</span></>} · {ok.summary.imports[0]!.file?.startsWith("Rolled over") ? "planned" : "imported"} {when(ok.summary.imports[0]!.at)}{ok.summary.imports[0]!.by ? ` by ${ok.summary.imports[0]!.by}` : ""}</>
        : "Newman's class list for the term: every class, room and instructor."}
      actions={<>
        {ok && <Button variant="outline" className="h-9" render={<Link href={`/scheduling/issues?run=${ok.summary.imports[0]!.runId}`} />}><Wrench /> See its issues</Button>}
        {props.canImport && <ImportTermButton semesters={"semesters" in props ? props.semesters : []} term={ok?.summary.term} />}
      </>}
    />
  );

  if (!ok) {
    const text = { off: "Course scheduling isn't connected.", error: "Couldn't reach the course scheduling data. Try again in a moment.", empty: "No term is loaded yet." }[props.state as "off" | "error" | "empty"];
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        {header}
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-muted"><FileSpreadsheet className="size-5 text-muted-foreground" /></span>
          <p className="font-medium">{text}</p>
          {props.state === "empty" && <p className="max-w-sm text-sm text-muted-foreground">Import the term&apos;s section list (.xlsx). You&apos;ll see what it contains before anything is saved.</p>}
        </div>
      </div>
    );
  }

  const t = ok.summary, s = t.sections, latest = t.imports[0]!;

  return (
    <div className={cn("mx-auto flex w-full max-w-6xl flex-col gap-5", VIZ)}>
      {header}

      {/* the term at a glance */}
      <div className={cn("grid grid-cols-2 divide-x divide-y overflow-hidden rounded-2xl border bg-card md:grid-cols-4 md:divide-y-0", SHADOW)}>
        {[
          { label: "Classes", value: s.offered, sub: (["campus", "off_site", "online", "arranged"] as const).map((h) => `${ok.data.classes.filter((c) => c.offered && howOf(c) === h).length} ${HOW_LABEL[h].toLowerCase()}`).join(" · ") },
          { label: "Rooms", value: t.rooms.used, sub: "In use this term" },
          { label: "Instructors", value: t.instructors.teaching, sub: (() => { const c = instructorCounts(ok.data.instructors); return `${c.full} full · ${c.room} can take more${c.over ? ` · ${c.over} over` : ""}`; })() },
        ].map((x) => (
          <div key={x.label} className="px-5 py-4">
            <div className="text-xs text-muted-foreground">{x.label}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{x.value}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{x.sub}</div>
          </div>
        ))}
        {/* classes with no instructor yet: opens the list of them */}
        <button type="button" onClick={showUnassigned} disabled={!t.missing.instructor}
          className={cn("group flex flex-col items-start justify-start px-5 py-4 text-left transition disabled:pointer-events-none", t.missing.instructor > 0 ? "bg-red-50 text-red-900 hover:bg-red-100/80 dark:bg-red-950/40 dark:text-red-100 dark:hover:bg-red-950/60" : "hover:bg-muted/50")}>
          <div className={cn("text-xs", t.missing.instructor > 0 ? "text-red-800/80 dark:text-red-200/80" : "text-muted-foreground")}>Unassigned classes</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{t.missing.instructor}</div>
          <div className={cn("mt-0.5 flex items-center gap-1 truncate text-xs", t.missing.instructor > 0 ? "text-red-800/80 dark:text-red-200/80" : "text-muted-foreground")}>
            {t.missing.instructor > 0 ? <>Need an instructor <ChevronRight className="size-3 transition group-hover:translate-x-0.5" /></> : "Every class has an instructor"}
          </div>
        </button>
      </div>

      <div id="browse" className="scroll-mt-4">
        <Panel icon={Table2} title="Browse the term" sub="Every class, room and instructor this term">
          <TermBrowse key={focusKey} focus={focus} tab={tab} runId={latest.runId} {...ok.data} onTab={(v) => {
            setTab(v);
            window.history.replaceState(null, "", `/scheduling/term?${new URLSearchParams({ term: t.term, tab: v })}`);
          }} />
        </Panel>
      </div>

      {t.imports.length > 1 && (
        <details className="rounded-2xl border bg-card px-5 py-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Earlier files of this term ({t.imports.length - 1})</summary>
          <ul className="mt-2 list-disc pl-5 text-muted-foreground">
            {t.imports.slice(1).map((i) => <li key={i.runId}>{i.label}: {i.file ?? "file"}, {when(i.at)}{i.by ? ` by ${i.by}` : ""}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

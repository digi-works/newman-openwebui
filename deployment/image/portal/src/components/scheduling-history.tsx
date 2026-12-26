"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarPlus, CheckCircle2, FileUp, PencilLine, Search, Sparkles, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Activity, ActivityKind } from "@/lib/scheduling-activity";
import { madeWhen } from "@/lib/scheduling-runs";
import { relativeDay } from "@/lib/store";
import { termName } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

const ORDER = ["Today", "Yesterday", "Earlier this week", "Older"];
const KIND: Record<ActivityKind, { icon: LucideIcon; label: string; tone: string }> = {
  import: { icon: FileUp, label: "Import", tone: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300" },
  rollover: { icon: CalendarPlus, label: "Rolled over", tone: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300" },
  generate: { icon: Sparkles, label: "Generated", tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300" },
  edit: { icon: PencilLine, label: "Edited", tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300" },
  approve: { icon: CheckCircle2, label: "Approved", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
};
const FILTERS: { value: ActivityKind | ""; label: string }[] = [
  { value: "", label: "All" }, { value: "import", label: "Imports" }, { value: "rollover", label: "Rollovers" }, { value: "generate", label: "Generated" }, { value: "edit", label: "Edits" }, { value: "approve", label: "Approvals" },
];

/** Who did what in course scheduling: every import, generated draft, hand edit and approval, newest first. */
export function SchedulingHistory({ items, state }: { items: Activity[]; state: "ok" | "off" | "error" }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ActivityKind | "">("");
  if (state !== "ok") {
    return <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
      {state === "off" ? "Course scheduling isn't connected." : "Couldn't load the course scheduling history. Try again in a moment."}</p>;
  }
  const s = q.trim().toLowerCase();
  const shown = items.filter((a) => (!kind || a.kind === kind) && (!s || `${a.title} ${a.detail} ${a.who} ${termName(a.term)}`.toLowerCase().includes(s)));
  const groups = new Map<string, Activity[]>();
  for (const a of shown) { const g = relativeDay(Date.parse(a.at)); groups.set(g, [...(groups.get(g) ?? []), a]); }
  const count = (k: ActivityKind | "") => items.filter((a) => !k || a.kind === k).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.value} onClick={() => setKind(f.value)} aria-pressed={kind === f.value}
              className={cn("rounded-full border px-3 py-1 text-xs", kind === f.value ? "border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-100" : "text-muted-foreground hover:bg-muted")}>
              {f.label} <span className="tabular-nums opacity-70">{count(f.value)}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search drafts, people, terms" aria-label="Search course scheduling history" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">{q || kind ? "Nothing matches." : "Nothing done in course scheduling yet."}</div>
      ) : ORDER.filter((g) => groups.has(g)).map((g) => (
        <section key={g} className="space-y-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g}</h2>
          <ol className="divide-y rounded-xl border bg-card">
            {groups.get(g)!.map((a) => {
              const k = KIND[a.kind];
              return (
                <li key={a.key}>
                  <Link href={`/scheduling/timetable?run=${a.runId}`} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                    <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", k.tone)}><k.icon className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium">{a.title}</span>
                        <span className="text-xs text-muted-foreground">{k.label}</span>
                      </div>
                      {a.detail && <p className="text-sm text-muted-foreground">{a.detail}</p>}
                      <p className="mt-0.5 text-xs text-muted-foreground">{a.who}</p>
                    </div>
                    <time dateTime={a.at} className="shrink-0 text-xs tabular-nums text-muted-foreground">{madeWhen(a.at)}</time>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

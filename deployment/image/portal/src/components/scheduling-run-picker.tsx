"use client";

import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Run } from "@/lib/course-scheduling";
import { groupRuns, latestDrafts, madeBy, madeWhen } from "@/lib/scheduling-runs";
import { cn } from "@/lib/utils";

/**
 * The timetables to choose from, as one dropdown, however many drafts there are: the university's original pinned on top, then the drafts
 * newest first, each with when and by whom it was made and its real clashes. Each choice is a link that keeps the rest of the page's choices.
 */
export function RunPicker({ runs, run, href }: { runs: Run[]; run: Run; href: (id: number) => string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  // only this semester's timetables: pick the semester on the Dashboard
  const { originals, drafts } = useMemo(() => groupRuns(runs.filter((r) => r.term === run.term), q), [runs, run.term, q]);
  const first = originals[0] ?? drafts[0];
  const latest = useMemo(() => latestDrafts(runs), [runs]);

  const choose = (id: number) => { setOpen(false); setQ(""); router.push(href(id)); };

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
      <Popover.Trigger
        className="inline-flex h-9 max-w-full items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted"
        aria-label={`Timetable: ${run.label}. Choose another`}>
        <span className="text-muted-foreground">Timetable</span>
        <span className="truncate">{run.label}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" className="z-50">
          <Popover.Popup className="w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none">
            <div className="flex items-center gap-2 border-b px-3">
              <Search className="size-4 text-muted-foreground" />
              <input
                autoFocus value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && first) { e.preventDefault(); choose(first.id); } }}
                placeholder="Search by name, person or date"
                aria-label="Search timetables"
                className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            </div>
            <div className="max-h-80 overflow-y-auto py-1">
              {originals.length > 0 && <Group title="Original">{originals.map((r) => <Item key={r.id} r={r} current={r.id === run.id} href={href(r.id)} onPick={() => choose(r.id)} />)}</Group>}
              {drafts.length > 0 && <Group title={`Drafts, newest first (${drafts.length})`}>{drafts.map((r) => <Item key={r.id} r={r} latest={latest.has(r.id)} current={r.id === run.id} href={href(r.id)} onPick={() => choose(r.id)} />)}</Group>}
              {!first && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No timetable matches &ldquo;{q}&rdquo;.</p>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title} className="py-1">
      <p className="px-3 pb-1 pt-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/** Marks the newest draft of the term. */
export const LatestTag = ({ label = "Latest" }: { label?: string }) => (
  <span className="inline-flex shrink-0 items-center rounded-full bg-foreground px-2 py-0.5 text-[11px] font-medium leading-none text-background">{label}</span>
);

function Item({ r, current, latest, href, onPick }: { r: Run; current: boolean; latest?: boolean; href: string; onPick: () => void }) {
  return (
    <Link
      href={href} aria-current={current ? "page" : undefined}
      onClick={(e) => { e.preventDefault(); onPick(); }}
      className={cn("flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none", current && "bg-muted/60")}>
      <Check className={cn("size-4 shrink-0", current ? "text-primary" : "invisible")} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="truncate font-medium">{r.label}</span>{latest && <LatestTag />}</span>
        {!r.original && (
          <span className="block truncate text-xs text-muted-foreground" title={r.createdBy ?? undefined}>
            {madeWhen(r.createdAt)}{r.createdBy ? ` · ${madeBy(r.createdBy)}` : ""}
          </span>
        )}
      </span>
      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        r.clashes > 0 ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400")}
        title={`${r.clashes} real clash${r.clashes === 1 ? "" : "es"}`}>
        {r.clashes} {r.clashes === 1 ? "clash" : "clashes"}
      </span>
    </Link>
  );
}

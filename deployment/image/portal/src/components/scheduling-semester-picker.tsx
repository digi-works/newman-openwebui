"use client";

import { Popover } from "@base-ui/react/popover";
import { CalendarRange, Check, ChevronDown, Leaf, type LucideIcon, Snowflake, Sprout, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { campusDate } from "@/lib/campus-time";
import type { Semester } from "@/lib/course-scheduling";
import { roleLabel, termRoles } from "@/lib/scheduling-terms";
import { cn } from "@/lib/utils";

/** A season's icon, so semesters read at a glance: leaf for fall, snowflake for winter, sprout for spring, sun for summer. */
const SEASON: Record<string, { icon: LucideIcon; tone: string }> = {
  FA: { icon: Leaf, tone: "text-orange-600 dark:text-orange-400" },
  WI: { icon: Snowflake, tone: "text-sky-600 dark:text-sky-400" },
  SP: { icon: Sprout, tone: "text-emerald-600 dark:text-emerald-400" },
  SU: { icon: Sun, tone: "text-amber-500 dark:text-amber-400" },
};
export function SeasonIcon({ id, muted }: { id: string; muted?: boolean }) {
  const s = SEASON[id.slice(4)];
  const Icon = s?.icon ?? CalendarRange;
  return <Icon className={cn("size-4 shrink-0", s?.tone ?? "text-muted-foreground", muted && "opacity-55")} />;
}

/** The semester the Dashboard shows. Imported semesters first, with their draft count; the rest can be picked to import their file. */
export function SemesterPicker({ semesters, current, href, onChange, className }: {
  semesters: Semester[]; current: string; href?: (id: string) => string; onChange?: (id: string) => void; className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const name = (id: string) => semesters.find((s) => s.id === id)?.name ?? id;
  const ready = semesters.filter((s) => s.imported), later = semesters.filter((s) => !s.imported);
  const roles = termRoles(semesters, campusDate());   // [Current Active Term], [Current Planning Term] (NU-89)
  const pick = (id: string) => {
    if (onChange) { setOpen(false); onChange(id); return; }
    document.cookie = `scheduling_term=${id}; path=/; max-age=31536000; samesite=lax`;   // Term data, Timetable and Issues open on it too
    setOpen(false); if (href) router.push(href(id));
  };
  const Item = ({ s }: { s: Semester }) => (
    <Link href={href ? href(s.id) : "#"} onClick={(e) => { e.preventDefault(); pick(s.id); }} aria-current={s.id === current ? "page" : undefined}
      className={cn("flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted", s.id === current && "bg-muted/60")}>
      <SeasonIcon id={s.id} muted={!s.imported} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("font-medium", !s.imported && "text-muted-foreground")}>{s.name}</span>
        {roleLabel(s.id, roles) && <span className="text-[11px] font-medium text-primary">{roleLabel(s.id, roles)}</span>}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">{s.imported ? `${s.drafts} draft${s.drafts === 1 ? "" : "s"}` : "No file yet"}</span>
      <Check className={cn("size-4 shrink-0", s.id === current ? "text-foreground" : "invisible")} />
    </Link>
  );
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={`Term: ${name(current)}. Choose another`}
        className={cn("inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium shadow-xs hover:bg-muted", className)}>
        <SeasonIcon id={current} />
        <span className="text-muted-foreground">Term</span>
        <span>{name(current)}</span>
        <ChevronDown className="ml-auto size-4 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-50">
          <Popover.Popup className="w-[max(18rem,var(--anchor-width))] overflow-hidden rounded-xl border bg-popover py-1 text-popover-foreground shadow-lg outline-none">
            {ready.length > 0 && <p className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Imported</p>}
            {ready.map((s) => <Item key={s.id} s={s} />)}
            {later.length > 0 && <p className="mt-1 border-t px-3 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Other terms</p>}
            <div className="max-h-60 overflow-y-auto">{later.map((s) => <Item key={s.id} s={s} />)}</div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

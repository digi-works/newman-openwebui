"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { SegmentedTabs } from "@/components/segmented-tabs";
import { Input } from "@/components/ui/input";
import type { TermClass, TermInstructor, TermRoom } from "@/lib/course-scheduling";
import { sectionName } from "@/lib/scheduling-issues";
import {
  ANY_KIND, type ClassFilter, classCounts, filterClasses, filterInstructors, filterKind, filterRooms, gaps, type InstructorFilter,
  instructorCounts, type Kind, kindOptions, MODE, overLoad, pageList, ROOM_TYPE, roomTypeOptions, runsText, loadStatus, loadText } from "@/lib/term-data";
import { DAY_NAME, time12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export type Tab = "classes" | "rooms" | "instructors";
const SIZES = [10, 20] as const;   // rows a page

/** A value as shown in the table: estimated or given, it reads the same. */
function Val({ children }: { children: React.ReactNode; guess?: boolean; title?: string }) {
  return <>{children}</>;
}
const Missing = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-[#f4877f]/15 px-2 py-0.5 text-xs font-medium text-[#c2493f] dark:text-[#f4877f]">{children}</span>
);

function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; n: number }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
      {items.map((i) => (
        <button key={i.value} onClick={() => onChange(i.value)} aria-pressed={value === i.value}
          className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", value === i.value
            ? i.value === ("unassigned" as T)
              ? "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100"
              : "border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-100"
            : i.value === ("unassigned" as T)
              ? "border-red-200 bg-card text-red-800 hover:bg-red-50 dark:border-red-900 dark:text-red-200"
              : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground")}>
          {i.label} <span className="tabular-nums opacity-70">{i.n}</span>
        </button>
      ))}
    </div>
  );
}

type Paging = { page: number; size: number; setPage: (p: number) => void; setSize: (n: number) => void };

function usePaging(): Paging {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(SIZES[0]);
  return { page, size, setPage, setSize };
}

/** Page numbers to click through (‹ 1 2 3 … 57 ›), and how many rows a page: 10 or 20. */
function Pager({ total, page, size, setPage, setSize }: Paging & { total: number }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const btn = "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 tabular-nums hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2 text-sm text-muted-foreground">
      <span className="tabular-nums">{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}</span>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-0.5">
          <button aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)} className={btn}><ChevronLeft className="size-4" /></button>
          {pageList(page, pages).map((p, i) => p === null
            ? <span key={`gap-${i}`} className="px-1">…</span>
            : <button key={p} aria-label={`Page ${p + 1}`} aria-current={p === page ? "page" : undefined} onClick={() => setPage(p)}
                className={cn(btn, p === page && "bg-primary font-medium text-primary-foreground hover:bg-primary")}>{p + 1}</button>)}
          <button aria-label="Next page" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className={btn}><ChevronRight className="size-4" /></button>
        </nav>
      )}
      <label className="flex items-center gap-2">
        Rows
        <select aria-label="Rows a page" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }} className="h-8 rounded-md border bg-card px-1.5">
          {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
  );
}

function Table({ head, children, total, paging }: { head: string[]; children: React.ReactNode; total: number; paging: Paging }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
            <tr>{head.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y">{children}</tbody>
        </table>
      </div>
      {total === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing matches.</p> : <Pager total={total} {...paging} />}
    </div>
  );
}

const when = (c: TermClass) => c.days && c.start && c.end ? `${c.days.split("").map((d) => DAY_NAME[d]).join(" ")} ${time12(c.start)}–${time12(c.end)}` : null;

/** A compact dropdown filter: "How  All ▾", with each choice's count. */
function Pick1({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; n: number }[] }) {
  return (
    <label className={cn("relative inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card pr-7 pl-3 text-xs transition hover:bg-muted", value && "border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-100")}>
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value ? options.find((o) => o.value === value)?.label ?? value : "All"}</span>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-muted-foreground" />
      <select aria-label={label} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">
        <option value="">All</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.n})</option>)}
      </select>
    </label>
  );
}

function Classes({ rows, runId, focus }: { rows: TermClass[]; runId: number; focus?: "unassigned" }) {
  const [f, setF] = useState<ClassFilter>("all");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>(ANY_KIND);
  const [unassigned, setUnassigned] = useState(focus === "unassigned");
  const paging = usePaging();
  const { page, size, setPage } = paging;
  const list = filterKind(filterClasses(rows, f, q), kind).filter((x) => !unassigned || (x.offered && !x.instructor));
  const c = classCounts(rows);
  const opts = kindOptions(rows.filter((x) => x.offered));
  const setK = (k: Partial<Kind>) => { setKind({ ...kind, ...k }); setPage(0); };
  const anyKind = kind.place || kind.part;
  // one chip row like Instructors: all offered, how each is taught, and the ones no longer offered
  const chip = unassigned ? "unassigned" : f === "dropped" ? "dropped" : kind.how || "all";
  const onChip = (v: string) => {
    setUnassigned(v === "unassigned");
    if (v === "dropped") { setF("dropped"); setKind({ ...kind, how: "" }); }
    else { setF("all"); setKind({ ...kind, how: v === "all" || v === "unassigned" ? "" : (v as Kind["how"]) }); }
    setPage(0);
  };
  const noInstructor = rows.filter((x) => x.offered && !x.instructor).length;
  return (
    <div className="space-y-3">
      <Bar q={q} setQ={(v) => { setQ(v); setPage(0); }} placeholder="Search section, title, room or instructor">
        <div className="space-y-2">
          <Chips value={chip} onChange={onChip} items={[
            { value: "all", label: "All offered", n: c.all },
            ...opts.how.map((o) => ({ value: o.value as string, label: o.label, n: o.n })),
            ...(noInstructor ? [{ value: "unassigned", label: "Unassigned", n: noInstructor }] : []),
            ...(c.dropped ? [{ value: "dropped", label: "No longer offered", n: c.dropped }] : []),
          ]} />
          <div className="flex flex-wrap items-center gap-2">
            <Pick1 label="Room type" value={kind.place} onChange={(v) => setK({ place: v })} options={opts.place} />
            <Pick1 label="Starts" value={kind.part} onChange={(v) => setK({ part: v })} options={opts.part} />
            {anyKind && <button onClick={() => setK({ place: "", part: "" })} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-3.5" /> Clear</button>}
          </div>
        </div>
      </Bar>
      <Table head={["Section", "When", "Room", "Instructor", "Enrolled", "Seat limit", "Room type", "Modality"]} total={list.length} paging={paging}>
        {list.slice(page * size, (page + 1) * size).map((x) => {
          const g = gaps(x);
          return (
            <tr key={x.id} className={cn(g.length > 0 && "bg-red-50/60 dark:bg-red-950/20", !x.offered && "opacity-60")}>
              <td className="px-3 py-2">
                <div className="font-mono font-medium">{sectionName(x.id)}</div>
                <div className="max-w-64 truncate text-xs text-muted-foreground" title={x.title}>{x.title}</div>
              </td>
              <td className="whitespace-nowrap px-3 py-2">{when(x) ?? (g.includes("time") ? <Missing>No time</Missing> : <span className="text-muted-foreground">No set time</span>)}</td>
              <td className="whitespace-nowrap px-3 py-2">
                {x.room ? <Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=room&key=${encodeURIComponent(x.room)}`}>{x.room}</Link>
                  : g.includes("room") ? <Missing>No room</Missing> : <span className="text-muted-foreground">None needed</span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2">
                {x.instructor ? <Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=instructor&key=${encodeURIComponent(x.instructor)}`}>{x.instructor}</Link>
                  : x.offered ? <Missing>Staff TBD</Missing> : "—"}
              </td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{x.enrolled ?? "?"}</td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums"><Val guess={x.seatsGuessed} title="Estimated: enrolment rounded up to 5">{x.seats}</Val></td>
              <td className="whitespace-nowrap px-3 py-2">
                {x.roomType ? <Val guess={x.roomTypeGuessed} title="Guessed from what is taught in its room">{ROOM_TYPE[x.roomType] ?? x.roomType}</Val> : <span className="text-muted-foreground">No room</span>}
                {x.labOf && <div className="text-xs">Lab of <Val guess={x.labOfGuessed} title="Guessed from the catalog's corequisites">{sectionName(x.labOf)}</Val></div>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                {MODE[x.mode] ?? x.mode}{runsText(x) && <div className="text-xs">{runsText(x)}</div>}
                {!x.offered && <div className="text-xs">No longer offered</div>}
              </td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}

function Rooms({ rows, runId }: { rows: TermRoom[]; runId: number }) {
  const [q, setQ] = useState("");
  const paging = usePaging();
  const { page, size, setPage } = paging;
  const [type, setType] = useState("all");
  const list = filterRooms(rows, "all", q).filter((r) => type === "all" || r.type === type);
  return (
    <div className="space-y-3">
      <Bar q={q} setQ={(v) => { setQ(v); setPage(0); }} placeholder="Search room, building or type">
        <Chips value={type} onChange={(v) => { setType(v); setPage(0); }} items={[{ value: "all", label: "All in use", n: rows.length }, ...roomTypeOptions(rows)]} />
      </Bar>
      <Table head={["Room", "Building", "Seats", "Type", "Sections", "Hours a week", "Biggest section"]} total={list.length} paging={paging}>
        {list.slice(page * size, (page + 1) * size).map((r) => (
          <tr key={r.id}>
            <td className="whitespace-nowrap px-3 py-2 font-mono font-medium"><Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=room&key=${encodeURIComponent(r.id)}`}>{r.id}</Link></td>
            <td className="px-3 py-2">{r.building}</td>
            <td className="px-3 py-2 tabular-nums"><Val guess={r.capacityGuessed} title="Guessed: the biggest section held in it">{r.capacity}</Val></td>
            <td className="whitespace-nowrap px-3 py-2"><Val guess={r.typeGuessed} title="Guessed from what is taught in it">{ROOM_TYPE[r.type] ?? r.type}</Val></td>
            <td className="px-3 py-2 tabular-nums">{r.sections}</td>
            <td className="px-3 py-2 tabular-nums">{r.hours}</td>
            <td className="px-3 py-2 tabular-nums">{r.biggestClass ?? "?"}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

function Instructors({ rows, runId }: { rows: TermInstructor[]; runId: number }) {
  const [f, setF] = useState<InstructorFilter>("all");
  const [q, setQ] = useState("");
  const paging = usePaging();
  const { page, size, setPage } = paging;
  const list = filterInstructors(rows, f, q);
  const c = instructorCounts(rows);
  return (
    <div className="space-y-3">
      <Bar q={q} setQ={(v) => { setQ(v); setPage(0); }} placeholder="Search instructor">
        <Chips value={f} onChange={(v) => { setF(v); setPage(0); }} items={[
          { value: "all", label: "All teaching", n: c.all }, { value: "full", label: "Full load", n: c.full },
          { value: "room", label: "Can take more", n: c.room }, { value: "over", label: "Over maximum load", n: c.over },
          { value: "no-time", label: "A class with no time", n: c["no-time"] },
        ]} />
      </Bar>
      <Table head={["Instructor", "Credits / maximum", "Load", "Sections", "Employment", "Availability"]} total={list.length} paging={paging}>
        {list.slice(page * size, (page + 1) * size).map((i) => (
          <tr key={i.id}>
            <td className="whitespace-nowrap px-3 py-2 font-medium"><Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=instructor&key=${encodeURIComponent(i.name)}`}>{i.name}</Link></td>
            <td className={cn("whitespace-nowrap px-3 py-2 tabular-nums", overLoad(i) && "font-medium text-red-700 dark:text-red-400")}>
              {i.credits} / <Val guess={i.maxLoadGuessed} title="Guessed: 12 for full time (9+ credits), 6 for adjunct, or what they teach if more">{i.maxLoad}</Val>
            </td>
            <td className="whitespace-nowrap px-3 py-2">
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", { full: "bg-muted text-foreground", room: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300", over: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" }[loadStatus(i)])}>{loadText(i)}</span>
            </td>
            <td className="px-3 py-2 tabular-nums">{i.sections}{i.noTime > 0 && <span className="ml-2"><Missing>{i.noTime} with no time</Missing></span>}</td>
            <td className="whitespace-nowrap px-3 py-2"><Val guess={i.employmentGuessed} title="Guessed: full time when teaching 9 credits or more">{i.employment === "full_time" ? "Full time" : "Adjunct"}</Val></td>
            <td className="whitespace-nowrap px-3 py-2">
              {i.availability === "none" ? <span className="text-muted-foreground">Not given yet</span>
                : [i.unavailable && `${i.unavailable} can't-teach`, i.preferred && `${i.preferred} preferred`].filter(Boolean).join(", ") || "No limits"}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

function Bar({ q, setQ, placeholder, children }: { q: string; setQ: (v: string) => void; placeholder: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex-1">{children}</div>
      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search" placeholder={placeholder} className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
    </div>
  );
}

/** Term data's browse tabs: every class, room and instructor of the term, with what is missing and what is guessed marked. */
export function TermBrowse({ tab, classes, rooms, instructors, runId, onTab, focus }: {
  tab: Tab; classes: TermClass[]; rooms: TermRoom[]; instructors: TermInstructor[]; runId: number; onTab: (t: Tab) => void; focus?: "unassigned";
}) {
  return (
    <section className="space-y-4">
      <SegmentedTabs label="Browse" value={tab} onChange={(v) => onTab(v as Tab)} items={[
        { value: "classes", label: `Classes (${classes.filter((c) => c.offered).length})` },
        { value: "rooms", label: `Rooms (${rooms.length})` },
        { value: "instructors", label: `Instructors (${instructors.length})` },
      ]} />
      {tab === "classes" && <Classes rows={classes} runId={runId} focus={focus} />}
      {tab === "rooms" && <Rooms rows={rooms} runId={runId} />}
      {tab === "instructors" && <Instructors rows={instructors} runId={runId} />}
    </section>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { SegmentedTabs } from "@/components/segmented-tabs";
import { Input } from "@/components/ui/input";
import type { TermClass, TermInstructor, TermRoom } from "@/lib/course-scheduling";
import { sectionName } from "@/lib/scheduling-issues";
import {
  type ClassFilter, classCounts, filterClasses, filterInstructors, filterRooms, gaps, type InstructorFilter, instructorCounts, MODE, overLoad,
  pageList, PART, ROOM_TYPE, type RoomFilter, roomCounts,
} from "@/lib/term-data";
import { DAY_NAME, time12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";

export type Tab = "classes" | "rooms" | "instructors";
const SIZES = [10, 20] as const;   // rows a page

/** A value from Newman's file (plain), a guess (blue, dotted), or missing (amber). */
function Val({ children, guess, title }: { children: React.ReactNode; guess?: boolean; title?: string }) {
  if (!guess) return <>{children}</>;
  return <span title={title ?? "Guessed: a placeholder until Newman sends it"} className="text-blue-700 underline decoration-dotted underline-offset-2 dark:text-blue-400">{children}</span>;
}
const Missing = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">{children}</span>
);

function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; n: number }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
      {items.map((i) => (
        <button key={i.value} onClick={() => onChange(i.value)} aria-pressed={value === i.value}
          className={cn("rounded-full border px-3 py-1 text-xs transition-colors", value === i.value ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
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
    <div className="overflow-hidden rounded-2xl border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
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

function Classes({ rows, runId }: { rows: TermClass[]; runId: number }) {
  const [f, setF] = useState<ClassFilter>("all");
  const [q, setQ] = useState("");
  const paging = usePaging();
  const { page, size, setPage } = paging;
  const list = filterClasses(rows, f, q);
  const c = classCounts(rows);
  return (
    <div className="space-y-3">
      <Bar q={q} setQ={(v) => { setQ(v); setPage(0); }} placeholder="Search section, title, room or instructor">
        <Chips value={f} onChange={(v) => { setF(v); setPage(0); }} items={[
          { value: "all", label: "All offered", n: c.all }, { value: "gaps", label: "Missing something", n: c.gaps },
          { value: "guessed", label: "Has a guess", n: c.guessed }, ...(c.dropped ? [{ value: "dropped" as const, label: "No longer offered", n: c.dropped }] : []),
        ]} />
      </Bar>
      <Table head={["Section", "When", "Room", "Instructor", "Enrolled / seats", "Needs", "How"]} total={list.length} paging={paging}>
        {list.slice(page * size, (page + 1) * size).map((x) => {
          const g = gaps(x);
          return (
            <tr key={x.id} className={cn(g.length > 0 && "bg-amber-50/50 dark:bg-amber-950/10", !x.offered && "opacity-60")}>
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
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{x.enrolled ?? "?"} / <Val guess={x.seatsGuessed} title="Guessed: enrollment rounded up to 5">{x.seats}</Val></td>
              <td className="whitespace-nowrap px-3 py-2">
                {x.roomType ? <Val guess={x.roomTypeGuessed} title="Guessed from what is taught in its room">{ROOM_TYPE[x.roomType] ?? x.roomType}</Val> : <span className="text-muted-foreground">No room</span>}
                {x.labOf && <div className="text-xs">Lab of <Val guess={x.labOfGuessed} title="Guessed from the catalog's corequisites">{sectionName(x.labOf)}</Val></div>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                {MODE[x.mode] ?? x.mode}{x.subterm && x.subterm !== "0" ? <div className="text-xs">{PART[x.subterm] ?? `Part ${x.subterm}`}</div> : null}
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
  const [f, setF] = useState<RoomFilter>("all");
  const [q, setQ] = useState("");
  const paging = usePaging();
  const { page, size, setPage } = paging;
  const list = filterRooms(rows, f, q);
  const c = roomCounts(rows);
  return (
    <div className="space-y-3">
      <Bar q={q} setQ={(v) => { setQ(v); setPage(0); }} placeholder="Search room, building or type">
        <Chips value={f} onChange={(v) => { setF(v); setPage(0); }} items={[
          { value: "all", label: "All in use", n: c.all }, { value: "guessed", label: "Size or type guessed", n: c.guessed }
        ]} />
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
          { value: "all", label: "All teaching", n: c.all }, { value: "over", label: "Over maximum load", n: c.over },
          { value: "guessed", label: "Has a guess", n: c.guessed }, { value: "no-time", label: "A class with no time", n: c["no-time"] },
        ]} />
      </Bar>
      <Table head={["Instructor", "Credits / maximum", "Sections", "Employment", "Availability"]} total={list.length} paging={paging}>
        {list.slice(page * size, (page + 1) * size).map((i) => (
          <tr key={i.id}>
            <td className="whitespace-nowrap px-3 py-2 font-medium"><Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=instructor&key=${encodeURIComponent(i.name)}`}>{i.name}</Link></td>
            <td className={cn("whitespace-nowrap px-3 py-2 tabular-nums", overLoad(i) && "font-medium text-red-700 dark:text-red-400")}>
              {i.credits} / <Val guess={i.maxLoadGuessed} title="Guessed: 12 for full time (9+ credits), 6 for adjunct, or what they teach if more">{i.maxLoad}</Val>
            </td>
            <td className="px-3 py-2 tabular-nums">{i.sections}{i.noTime > 0 && <span className="ml-2"><Missing>{i.noTime} with no time</Missing></span>}</td>
            <td className="whitespace-nowrap px-3 py-2"><Val guess={i.employmentGuessed} title="Guessed: full time when teaching 9 credits or more">{i.employment === "full_time" ? "Full time" : "Adjunct"}</Val></td>
            <td className="whitespace-nowrap px-3 py-2">
              {i.availability === "none" ? <span className="text-muted-foreground">Not given yet</span> : (
                <Val guess={i.availability === "mock"} title="Made up until the instructor gives it (screen 3, Availability)">
                  {[i.unavailable && `${i.unavailable} can't-teach`, i.preferred && `${i.preferred} preferred`].filter(Boolean).join(", ") || "No limits"}
                </Val>
              )}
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
export function TermBrowse({ tab, classes, rooms, instructors, runId, onTab }: {
  tab: Tab; classes: TermClass[]; rooms: TermRoom[]; instructors: TermInstructor[]; runId: number; onTab: (t: Tab) => void;
}) {
  return (
    <section className="space-y-4">
      <SegmentedTabs label="Browse" value={tab} onChange={(v) => onTab(v as Tab)} items={[
        { value: "classes", label: `Classes (${classes.filter((c) => c.offered).length})` },
        { value: "rooms", label: `Rooms (${rooms.length})` },
        { value: "instructors", label: `Instructors (${instructors.length})` },
      ]} />
      {tab === "classes" && <Classes rows={classes} runId={runId} />}
      {tab === "rooms" && <Rooms rows={rooms} runId={runId} />}
      {tab === "instructors" && <Instructors rows={instructors} runId={runId} />}
    </section>
  );
}

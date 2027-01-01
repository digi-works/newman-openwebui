"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Popover } from "@base-ui/react/popover";
import { ArrowDown, ArrowUp, ArrowUpDown, Bookmark, Check, ChevronDown, Columns3, Download, Filter, GripVertical, Search, Trash2, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { TermClass } from "@/lib/course-scheduling";
import { gaps } from "@/lib/term-data";
import {
  applyTable, BUILT_IN_VIEWS, COLUMN, COLUMNS, type ColKey, DEFAULT_FILTERS, DEFAULT_VIEW, EMPTY, type Filters, filterOptions, moveColumn,
  parseColumns, parseViews, tableRecords, toCsvText, type View } from "@/lib/term-table";
import { termName } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

const SIZES = [10, 20, 50] as const;
const VIEWS_KEY = "term-data-views", COLS_KEY = "term-data-columns";

/* ---------- this browser's saved views and columns (kept in localStorage, read the same way on every page) ---------- */
const listeners = new Set<() => void>();
function useStored(key: string): [string | null, (v: string | null) => void] {
  const v = useSyncExternalStore(
    (cb) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; },
    () => window.localStorage.getItem(key),
    () => null,
  );
  const set = (x: string | null) => { if (x === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, x); listeners.forEach((l) => l()); };
  return [v, set];
}

const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium shadow-xs transition hover:bg-muted";
const on = "border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-100";
const popup = "rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none";
const Missing = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-[#f4877f]/15 px-2 py-0.5 text-xs font-medium text-[#c2493f] dark:text-[#f4877f]">{children}</span>
);
const valueLabel = (v: string) => (v === EMPTY ? "None" : v);

function Menu({ trigger, label, active, children, className }: { trigger: React.ReactNode; label: string; active?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} className={cn(btn, active && on)}>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-50">
          <Popover.Popup className={cn(popup, className)}>{children}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const find1 = (k: ColKey) => { const l = COLUMN[k].label.toLowerCase(); return `Find ${/^[aeiou]/.test(l) ? "an" : "a"} ${l}`; };

/** One Filter button for every column (NU-109): pick a column on the left, tick its values on the right. */
function FilterMenu({ rows, q, filters, setFilters }: { rows: TermClass[]; q: string; filters: Filters; setFilters: (f: Filters) => void }) {
  const cols = COLUMNS.filter((c) => c.filter);
  const [key, setKey] = useState<ColKey>("room");
  const [find, setFind] = useState("");
  const opts = filterOptions(rows, key, q, filters).filter((o) => !find || valueLabel(o.value).toLowerCase().includes(find.toLowerCase()));
  const kept = filters[key] ?? [];
  const toggle = (v: string) => {
    const next = kept.includes(v) ? kept.filter((x) => x !== v) : [...kept, v];
    const f = { ...filters }; if (next.length) f[key] = next; else delete f[key];
    setFilters(f);
  };
  const count = Object.values(filters).filter((v) => v?.length).length;
  return (
    <Menu label="Filter" active={count > 0} className="flex w-[30rem] max-w-[calc(100vw-2rem)]"
      trigger={<><Filter className="size-3.5" /> Filter{count > 0 && <span className="tabular-nums opacity-70">{count}</span>}</>}>
      <ul className="w-40 shrink-0 border-r py-1">
        {cols.map((c) => (
          <li key={c.key}>
            <button onClick={() => { setKey(c.key); setFind(""); }} aria-current={key === c.key}
              className={cn("flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-muted", key === c.key && "bg-muted font-medium")}>
              {c.label}{filters[c.key]?.length ? <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{filters[c.key]!.length}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-1 p-2">
        <Input aria-label={find1(key)} placeholder={find1(key)} value={find} onChange={(e) => setFind(e.target.value)} className="h-8 text-xs" />
        <div className="mt-2 max-h-64 overflow-y-auto">
          {opts.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">Nothing to pick.</p>}
          {opts.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted">
              <Checkbox checked={kept.includes(o.value)} onCheckedChange={() => toggle(o.value)} />
              <span className={cn("min-w-0 flex-1 truncate", o.value === EMPTY && "italic text-muted-foreground")}>{valueLabel(o.value)}</span>
              <span className="tabular-nums text-muted-foreground">{o.n}</span>
            </label>
          ))}
        </div>
        {kept.length > 0 && <button onClick={() => { const f = { ...filters }; delete f[key]; setFilters(f); }} className="mt-1 px-2 text-xs text-muted-foreground hover:text-foreground">Clear {COLUMN[key].label}</button>}
      </div>
    </Menu>
  );
}

/** Show or hide each column (NU-110); drag the headers to change their order (NU-108). */
function ColumnsMenu({ cols, setCols }: { cols: ColKey[]; setCols: (c: ColKey[]) => void }) {
  const hidden = COLUMNS.filter((c) => !cols.includes(c.key)).map((c) => c.key);
  return (
    <Menu label="Columns" trigger={<><Columns3 className="size-3.5" /> Columns</>} className="w-56 py-1">
      <p className="px-3 pt-1.5 pb-1 text-[11px] text-muted-foreground">Tick the columns to show. Drag a column&apos;s header to move it.</p>
      <div className="max-h-72 overflow-y-auto">
        {[...cols, ...hidden].map((k) => (
          <label key={k} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs hover:bg-muted">
            <Checkbox checked={cols.includes(k)} disabled={cols.length === 1 && cols.includes(k)}
              onCheckedChange={() => setCols(cols.includes(k) ? cols.filter((x) => x !== k) : [...cols, k])} />
            {COLUMN[k].label}
          </label>
        ))}
      </div>
      <button onClick={() => setCols(DEFAULT_VIEW.columns)} className="mt-1 w-full border-t px-3 pt-2 pb-1.5 text-left text-xs text-muted-foreground hover:text-foreground">Back to the default columns</button>
    </Menu>
  );
}

/** Named views (NU-110): the built in ones, and any this person saved in this browser. */
function ViewsMenu({ cols, setCols, saved, setSaved }: { cols: ColKey[]; setCols: (c: ColKey[]) => void; saved: View[]; setSaved: (v: View[]) => void }) {
  const [name, setName] = useState("");
  const all = [...BUILT_IN_VIEWS, ...saved];
  const current = all.find((v) => v.columns.join() === cols.join());
  const save = () => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    setSaved([...saved.filter((v) => v.name.toLowerCase() !== n.toLowerCase()), { name: n, columns: cols }]);
    setName("");
  };
  return (
    <Menu label="Views" trigger={<><Bookmark className="size-3.5" /> {current?.name ?? "Custom view"} <ChevronDown className="size-3.5 text-muted-foreground" /></>} className="w-64 py-1">
      {all.map((v) => (
        <div key={v.name} className="group flex items-center hover:bg-muted">
          <button onClick={() => setCols(v.columns)} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-xs">
            <Check className={cn("size-3.5 shrink-0", current?.name === v.name ? "opacity-100" : "opacity-0")} />
            <span className="truncate">{v.name}</span>
          </button>
          {!v.builtIn && (
            <button aria-label={`Delete ${v.name}`} onClick={() => setSaved(saved.filter((x) => x.name !== v.name))} className="mr-2 rounded p-1 text-muted-foreground opacity-0 hover:text-red-600 group-hover:opacity-100 focus:opacity-100">
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="mt-1 flex gap-1.5 border-t px-2 pt-2 pb-1">
        <Input aria-label="Name this view" placeholder="Save these columns as…" value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" maxLength={40} />
        <button type="submit" disabled={!name.trim()} className={cn(btn, "shrink-0 disabled:opacity-50")}>Save</button>
      </form>
    </Menu>
  );
}

/** Export what the table shows, filtered and with its columns (NU-112). CSV is made here; Excel and PDF on the server, with the logo. */
function ExportMenu({ term, records }: { term: string; records: () => string[][] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const base = `Classes-${termName(term).replace(/\s+/g, "-")}`;
  const get = async (format: "xlsx" | "pdf" | "csv") => {
    setError(null);
    const r = records();
    if (format === "csv") return save(new Blob([toCsvText(r)], { type: "text/csv;charset=utf-8" }), `${base}.csv`);
    setBusy(format);
    try {
      const res = await fetch("/api/scheduling/term/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ term, format, records: r }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Could not make the file.");
      save(await res.blob(), `${base}.${format}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <Menu label="Export" trigger={<><Download className="size-3.5" /> {busy ? "Exporting…" : "Export"}</>} className="w-60 py-1">
      <p className="px-3 pt-1.5 pb-1 text-[11px] text-muted-foreground">The classes as filtered, with the columns shown.</p>
      {([["xlsx", "Excel"], ["pdf", "PDF, with the Newman logo"], ["csv", "CSV"]] as const).map(([f, l]) => (
        <button key={f} disabled={busy !== null} onClick={() => get(f)} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50">{l}</button>
      ))}
      {error && <p role="alert" className="px-3 py-1.5 text-xs text-red-600">{error}</p>}
    </Menu>
  );
}

/** One cell: its lines (several when the days have different times, NU-101), with links and what is missing marked. */
function Cell({ k, c, runId }: { k: ColKey; c: TermClass; runId: number }) {
  const lines = COLUMN[k].lines(c), g = gaps(c);
  if (!lines.length) {
    if ((k === "day" || k === "start" || k === "end")) return g.includes("time") ? (k === "day" ? <Missing>No time</Missing> : null) : k === "day" ? <span className="text-muted-foreground">No set time</span> : null;
    if (k === "room") return g.includes("room") ? <Missing>No room</Missing> : <span className="text-muted-foreground">None needed</span>;
    if (k === "instructor") return c.offered ? <Missing>Staff TBD</Missing> : <>—</>;
    return <span className="text-muted-foreground">—</span>;
  }
  if (k === "room" || k === "instructor") {
    const view = k === "room" ? "room" : "instructor";
    return <Link className="hover:underline" href={`/scheduling/timetable?run=${runId}&view=${view}&key=${encodeURIComponent(lines[0]!)}`}>{lines[0]}</Link>;
  }
  if (lines.length > 1) return <div className="space-y-0.5 text-xs leading-tight">{lines.map((l, i) => <div key={i}>{l}</div>)}</div>;
  return <>{lines[0]}</>;
}

/** Term data > Classes: a table to sort, filter, search, rearrange and export, with saved views (NU-99 to NU-112). */
export function ClassesTable({ rows, runId, term, focus }: { rows: TermClass[]; runId: number; term: string; focus?: "unassigned" }) {
  const [q, setQ] = useState("");
  const [filters, setFiltersRaw] = useState<Filters>(focus === "unassigned" ? { ...DEFAULT_FILTERS, instructor: [EMPTY] } : DEFAULT_FILTERS);
  const [sort, setSort] = useState<{ key: ColKey; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(SIZES[1]);
  const [drag, setDrag] = useState<ColKey | null>(null);
  const [rawCols, setRawCols] = useStored(COLS_KEY);
  const [rawViews, setRawViews] = useStored(VIEWS_KEY);
  const cols = useMemo(() => parseColumns(rawCols) ?? DEFAULT_VIEW.columns, [rawCols]);
  const saved = useMemo(() => parseViews(rawViews), [rawViews]);
  const setCols = (c: ColKey[]) => setRawCols(c.join() === DEFAULT_VIEW.columns.join() ? null : JSON.stringify(c));
  const setFilters = (f: Filters) => { setFiltersRaw(f); setPage(0); };

  const list = useMemo(() => applyTable(rows, q, filters, sort), [rows, q, filters, sort]);
  const pages = Math.max(1, Math.ceil(list.length / size)), p = Math.min(page, pages - 1);
  const chips = (Object.entries(filters) as [ColKey, string[]][]).filter(([, v]) => v?.length);
  const onSort = (k: ColKey) => setSort(!sort || sort.key !== k ? { key: k, dir: 1 } : sort.dir === 1 ? { key: k, dir: -1 } : null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search" placeholder="Search, e.g. NSG 4053, Smith, EH120" className="pl-9" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        <FilterMenu rows={rows} q={q} filters={filters} setFilters={setFilters} />
        <ColumnsMenu cols={cols} setCols={setCols} />
        <ViewsMenu cols={cols} setCols={setCols} saved={saved} setSaved={(v) => setRawViews(v.length ? JSON.stringify(v) : null)} />
        <div className="ml-auto"><ExportMenu term={term} records={() => tableRecords(list, cols)} /></div>
      </div>
      {q.includes(",") && <p className="text-xs text-muted-foreground">Showing classes that match any of: {q.split(",").map((t) => t.trim()).filter(Boolean).join(" · ")}</p>}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 py-0.5 pr-1 pl-2.5 text-xs text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-100">
              {COLUMN[k].label}: {v.slice(0, 3).map(valueLabel).join(", ")}{v.length > 3 && ` +${v.length - 3}`}
              <button aria-label={`Remove the ${COLUMN[k].label} filter`} onClick={() => { const f = { ...filters }; delete f[k]; setFilters(f); }} className="rounded-full p-0.5 hover:bg-indigo-100 dark:hover:bg-indigo-900"><X className="size-3" /></button>
            </span>
          ))}
          <button onClick={() => setFilters({})} className="px-1.5 text-xs text-muted-foreground hover:text-foreground">Clear all</button>
        </div>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
              <tr>
                {cols.map((k) => (
                  <th key={k} draggable onDragStart={(e) => { setDrag(k); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDrag(null)}
                    onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (drag) setCols(moveColumn(cols, drag, k)); setDrag(null); }}
                    aria-sort={sort?.key === k ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                    className={cn("group whitespace-nowrap px-1 py-1 font-medium", drag === k && "opacity-40")}>
                    <button onClick={() => onSort(k)} title="Click to sort; drag to move" aria-label={`${COLUMN[k].label}: sort, or drag to move`} className="inline-flex cursor-grab items-center gap-1 rounded-md px-2 py-1 uppercase hover:bg-muted hover:text-foreground active:cursor-grabbing">
                      <GripVertical className="-ml-1 size-3 opacity-0 group-hover:opacity-60" />
                      {COLUMN[k].label}
                      {sort?.key === k ? (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ArrowUpDown className="size-3 opacity-0 group-hover:opacity-50" />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.slice(p * size, (p + 1) * size).map((c) => (
                <tr key={c.id} className={cn(gaps(c).length > 0 && "bg-red-50/60 dark:bg-red-950/20", !c.offered && "opacity-60")}>
                  {cols.map((k) => (
                    <td key={k} className={cn("px-3 py-2 align-top", k === "title" ? "max-w-72" : "whitespace-nowrap", (k === "course" || k === "number" || k === "section") && "font-mono font-medium",
                      (k === "enrolled" || k === "seats") && "tabular-nums")}>
                      <Cell k={k} c={c} runId={runId} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing matches.</p> : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2 text-sm text-muted-foreground">
            <span className="tabular-nums">{p * size + 1}–{Math.min(list.length, (p + 1) * size)} of {list.length}</span>
            {pages > 1 && (
              <div className="flex items-center gap-1">
                <button disabled={p === 0} onClick={() => setPage(p - 1)} className="h-8 rounded-md px-2 hover:bg-muted disabled:opacity-40">Previous</button>
                <span className="tabular-nums">Page {p + 1} of {pages}</span>
                <button disabled={p >= pages - 1} onClick={() => setPage(p + 1)} className="h-8 rounded-md px-2 hover:bg-muted disabled:opacity-40">Next</button>
              </div>
            )}
            <label className="flex items-center gap-2">
              Rows
              <select aria-label="Rows a page" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }} className="h-8 rounded-md border bg-card px-1.5">
                {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Download, Loader2, Search } from "lucide-react";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { View } from "@/lib/timetable";
import { cn } from "@/lib/utils";

const FORMATS = [
  { format: "pdf", label: "PDF", hint: "to print or share" },
  { format: "xlsx", label: "Excel", hint: ".xlsx" },
  { format: "docx", label: "Word", hint: ".docx" },
  { format: "csv", label: "CSV", hint: "plain data" },
  { format: "ics", label: "Calendar", hint: "Outlook, Google" },
] as const;
type Format = (typeof FORMATS)[number]["format"];

const VIEW_NAME: Record<View, string> = { room: "Room", instructor: "Instructor", subject: "Subject", group: "Student group" };
const VIEW_PLURAL: Record<View, string> = { room: "rooms", instructor: "instructors", subject: "subjects", group: "student groups" };
const VIEWS: View[] = ["instructor", "room", "subject", "group"];
const MAX_FILES = 400;   // as the server allows

export type Choice = { value: string; label: string; count: number; detail?: string | null };
type Scope = "view" | "all" | "choose";

/** The download link for one format and scope; the server sends it as a file, so the page stays where it is. */
export function exportHref(runId: number, format: string, scope: { view: View; key: string } | null) {
  const q = new URLSearchParams({ format, ...(scope ? { scope: "view", view: scope.view, key: scope.key } : { scope: "all" }) });
  return `/api/scheduling/runs/${runId}/export?${q}`;
}

/** Saves what the server sent under the name it gave. */
async function save(res: Response) {
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "timetable";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}

function SelectAll({ all, some, onChange, label }: { all: boolean; some: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
      <Checkbox checked={all} indeterminate={some && !all} onCheckedChange={(v) => onChange(!!v)} /> {label}
    </label>
  );
}

/**
 * Export: choose what (this view, the whole timetable, or several rooms, instructors, subjects or student groups) and which formats
 * (PDF, Excel, Word, CSV, Calendar; any or all). One file downloads as itself, several as one .zip.
 */
export function ExportMenu({ runId, view, choice, choiceLabel, choices }: {
  runId: number; view: View; choice: string | null; choiceLabel: string | null; choices: (v: View) => Choice[];
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<Scope>(choice ? "view" : "all");
  const [pickView, setPickView] = useState<View>(view);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [formats, setFormats] = useState<Set<Format>>(new Set(["pdf"]));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const list = useMemo(() => (open ? choices(pickView) : []), [open, choices, pickView]);
  const needle = q.trim().toLowerCase();
  const shown = needle ? list.filter((c) => c.label.toLowerCase().includes(needle)) : list;
  const items = scope === "choose" ? picked.size : 1;
  const files = items * formats.size;

  function reset(o: boolean) {
    if (busy) return;
    setOpen(o);
    if (o) {
      setScope(choice ? "view" : "all"); setPickView(view); setPicked(new Set(choice ? [choice] : [])); setQ(""); setMsg(null);
    }
  }

  const toggle = <T,>(set: Set<T>, v: T, on: boolean) => { const n = new Set(set); if (on) n.add(v); else n.delete(v); return n; };

  async function go() {
    setBusy(true); setMsg(null);
    const body = scope === "all" ? { formats: [...formats], scope: "all" }
      : scope === "view" ? { formats: [...formats], scope: "view", view, keys: [choice] }
        : { formats: [...formats], scope: "view", view: pickView, keys: [...picked] };
    const res = await fetch(`/api/scheduling/runs/${runId}/export`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => null);
    if (!res || !res.ok) {
      const out = res ? await res.json().catch(() => ({})) : {};
      setBusy(false); setMsg({ ok: false, text: out.error ?? "That did not work." });
      return;
    }
    const name = await save(res);
    setBusy(false); setMsg({ ok: true, text: `Downloaded ${name}` });
  }

  const ready = formats.size > 0 && items > 0 && files <= MAX_FILES && (scope !== "view" || !!choice);

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger className="inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">
        <Download className="size-4" /> Export
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export timetable</DialogTitle>
          <DialogDescription>Choose what to export and in which formats. Several files download together as one .zip.</DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">What to export</legend>
          {([
            ["view", choice ? `This view: ${VIEW_NAME[view]} ${choiceLabel ?? choice}` : "This view (choose a room, instructor… first)"],
            ["all", "Whole timetable (every section, in one file per format)"],
            ["choose", "Choose several (one file each)"],
          ] as const).map(([v, label]) => (
            <label key={v} className={cn("flex cursor-pointer items-center gap-2 text-sm", v === "view" && !choice && "opacity-50")}>
              <input type="radio" name="export-scope" className="accent-primary" value={v} checked={scope === v} disabled={v === "view" && !choice}
                onChange={() => { setScope(v); setMsg(null); }} />
              <span className="truncate">{label}</span>
            </label>
          ))}

          {scope === "choose" && (
            <div className="ml-6 space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Choose by" value={pickView} onChange={(e) => { setPickView(e.target.value as View); setPicked(new Set()); setQ(""); }}
                  className="h-8 rounded-lg border bg-card px-2 text-sm">
                  {VIEWS.map((v) => <option key={v} value={v}>{VIEW_NAME[v]}</option>)}
                </select>
                <div className="relative min-w-40 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label={`Search ${VIEW_PLURAL[pickView]}`} placeholder={`Search ${VIEW_PLURAL[pickView]}`} className="h-8 pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
              </div>
              <SelectAll label={`Select all${needle ? " shown" : ""} (${shown.length})`}
                all={shown.length > 0 && shown.every((c) => picked.has(c.value))} some={shown.some((c) => picked.has(c.value))}
                onChange={(on) => setPicked((p) => { const n = new Set(p); for (const c of shown) { if (on) n.add(c.value); else n.delete(c.value); } return n; })} />
              <ul className="grid max-h-48 grid-cols-1 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2">
                {shown.map((c) => (
                  <li key={c.value}>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={picked.has(c.value)} onCheckedChange={(v) => setPicked((p) => toggle(p, c.value, !!v))} />
                      <span className="truncate">{c.label}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{c.count}</span>
                    </label>
                  </li>
                ))}
                {shown.length === 0 && <li className="text-sm text-muted-foreground">No {VIEW_PLURAL[pickView]} match.</li>}
              </ul>
              <p className="text-xs text-muted-foreground">{picked.size} of {list.length} {VIEW_PLURAL[pickView]} ticked</p>
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-2">
          <div className="flex items-center justify-between">
            <legend className="text-sm font-semibold">Formats</legend>
            <SelectAll label="Select all" all={formats.size === FORMATS.length} some={formats.size > 0}
              onChange={(on) => setFormats(new Set(on ? FORMATS.map((f) => f.format) : []))} />
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {FORMATS.map(({ format, label, hint }) => (
              <label key={format} className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
                formats.has(format) ? "border-primary/50 bg-primary/5" : "hover:bg-muted/60")}>
                <Checkbox checked={formats.has(format)} onCheckedChange={(v) => setFormats((f) => toggle(f, format, !!v))} />
                <FileTypeIcon type={format} />
                <span className="font-medium">{label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {msg && <p role={msg.ok ? "status" : "alert"} className={cn("text-sm", msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{msg.text}</p>}

        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">
            {files > MAX_FILES ? `${files} files: choose at most ${MAX_FILES}` : files === 0 ? "Nothing chosen yet" : files === 1 ? "1 file" : `${files} files in one .zip`}
          </span>
          <Button variant="outline" disabled={busy} onClick={() => reset(false)}>Cancel</Button>
          <Button disabled={!ready || busy} onClick={() => void go()}>
            {busy ? <><Loader2 className="animate-spin" /> Making {files === 1 ? "the file" : `${files} files`}…</> : files > 1 ? "Download .zip" : "Download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SeasonIcon, SemesterPicker } from "@/components/scheduling-semester-picker";
import type { Semester } from "@/lib/course-scheduling";
import type { ImportPreview } from "@/lib/scheduler-api";
import { changeText, hasChanges, previewHeadline, someSections } from "@/lib/scheduling-import";
import { sectionName } from "@/lib/scheduling-issues";
import { termName } from "@/lib/timetable-export";

type Step =
  | { s: "choose"; error?: string }
  | { s: "reading"; file: File }
  | { s: "preview"; file: File; p: ImportPreview; error?: string }
  | { s: "importing"; file: File; p: ImportPreview }
  | { s: "done"; text: string };

async function post(file: File, mode: "preview" | "import") {
  const form = new FormData();
  form.set("file", file);
  form.set("mode", mode);
  const res = await fetch("/api/scheduling/import", { method: "POST", body: form }).catch(() => null);
  const out = res ? await res.json().catch(() => ({})) : {};
  return res?.ok ? { ok: true as const, out } : { ok: false as const, error: (out.error as string) ?? "That did not work." };
}

/**
 * Import: the university's section list for one term (.xlsx). The file is read and compared first, and nothing is saved until Import is
 * pressed; then it becomes a new original timetable of its term, checked, and every timetable and draft already there stays.
 */
export function ImportTermButton({ label = "Import term file", semesters = [], term }: { label?: string; semesters?: Semester[]; term?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const first: Step = { s: "choose" };
  const [step, setStep] = useState<Step>(first);
  const [chosen, setChosen] = useState<string | undefined>(term ?? semesters[0]?.id);
  const busy = step.s === "reading" || step.s === "importing";
  const chosenName = semesters.find((x) => x.id === chosen)?.name ?? (chosen ? termName(chosen) : "");
  // the file says which term it is: it must be the semester picked
  const wrongTerm = (p: ImportPreview) => !!chosen && semesters.length > 0 && p.term !== chosen;

  async function read(file: File) {
    setStep({ s: "reading", file });
    const r = await post(file, "preview");
    setStep(r.ok ? { s: "preview", file, p: r.out as ImportPreview } : { s: "choose", error: r.error });
  }

  async function save(file: File, p: ImportPreview) {
    setStep({ s: "importing", file, p });
    const r = await post(file, "import");
    if (!r.ok) { setStep({ s: "preview", file, p, error: r.error }); return; }
    const s = r.out.summary;
    setStep({ s: "done", text: `${termName(r.out.term)} imported and checked: ${s.real_clashes} real clashes, ${s.gaps} gaps.` });
    router.push(`/scheduling/term?term=${encodeURIComponent(r.out.term)}`);
    router.refresh();
    setTimeout(() => setOpen(false), 1200);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (busy) return; setOpen(o); if (o) { setStep(first); setChosen(term ?? semesters[0]?.id); } }}>
      <DialogTrigger render={<Button className="h-9" />}><Upload /> {label}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import a timetable</DialogTitle>
          <DialogDescription>Pick the term, then add Newman&apos;s .xlsx section list for it. You see what it changes before anything is saved.</DialogDescription>
        </DialogHeader>

        {semesters.length > 0 && (step.s === "choose" || step.s === "reading") && (
          <SemesterPicker semesters={semesters} current={chosen!} onChange={setChosen} className="h-10 w-full" />
        )}
        {semesters.length > 0 && chosen && (step.s === "preview" || step.s === "importing") && (
          <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
            <SeasonIcon id={chosen} /> <span className="text-muted-foreground">Term</span> <span className="font-medium">{chosenName}</span>
          </div>
        )}
        {(step.s === "choose" || step.s === "reading") && (
          <div className="space-y-2">
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center hover:bg-muted/60 disabled:opacity-60">
              {step.s === "reading"
                ? <><Loader2 className="size-6 animate-spin text-muted-foreground" /><span>Reading {step.file.name}…</span></>
                : <><span className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"><Plus className="size-4" /> Import file</span><span className="text-xs text-muted-foreground">The .xlsx export for {chosenName || "the term"}, up to 10 MB</span></>}
            </button>
            <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void read(f); }} />
            {step.s === "choose" && step.error && <p role="alert" className="text-sm text-destructive">{step.error}</p>}
          </div>
        )}

        {(step.s === "preview" || step.s === "importing") && (
          <div className="max-h-[55vh] space-y-3 overflow-y-auto">
            <p className="text-xs text-muted-foreground">{step.file.name}</p>
            <p>{previewHeadline(step.p)}</p>
            {step.p.changed.length > 0 && (
              <div>
                <p className="font-medium">Changed ({step.p.changed.length})</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {step.p.changed.slice(0, 8).map((c) => <li key={c.section_id}><span className="font-mono text-foreground">{sectionName(c.section_id)}</span>: {changeText(c)}</li>)}
                  {step.p.changed.length > 8 && <li>and {step.p.changed.length - 8} more</li>}
                </ul>
              </div>
            )}
            {step.p.added.length > 0 && <p><span className="font-medium">New ({step.p.added.length}):</span> <span className="text-muted-foreground">{someSections(step.p.added)}</span></p>}
            {step.p.removed.length > 0 && (
              <p><span className="font-medium">No longer in the file ({step.p.removed.length}):</span> <span className="text-muted-foreground">{someSections(step.p.removed)}. They are marked no longer offered; older timetables still show them.</span></p>
            )}
            {step.p.new_rooms.length > 0 && <p><span className="font-medium">New rooms ({step.p.new_rooms.length}):</span> <span className="text-muted-foreground">{step.p.new_rooms.slice(0, 10).join(", ")}{step.p.new_rooms.length > 10 ? "…" : ""}</span></p>}
            {step.p.new_instructors.length > 0 && <p><span className="font-medium">New instructors ({step.p.new_instructors.length}):</span> <span className="text-muted-foreground">{step.p.new_instructors.slice(0, 10).join(", ")}{step.p.new_instructors.length > 10 ? "…" : ""}</span></p>}
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              Importing saves this file as a new original timetable of {termName(step.p.term)} and checks it. Every timetable and draft already there stays as it is.
              Room sizes, room types and instructor loads the file doesn&apos;t give are estimated, as before, and never replace real values.
            </p>
            {wrongTerm(step.p) && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">This file is for {termName(step.p.term)}, not {chosenName}. Choose the right file, or change the term.</p>}
            {step.s === "preview" && step.error && <p role="alert" className="text-sm text-destructive">{step.error}</p>}
          </div>
        )}

        {step.s === "done" && <p role="status" className="text-emerald-700 dark:text-emerald-400">{step.text}</p>}

        {(step.s === "preview" || step.s === "importing") && (
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setStep({ s: "choose" })}>Choose another file</Button>
            <Button disabled={busy || !hasChanges(step.p) || wrongTerm(step.p)} onClick={() => void save(step.file, step.p)}>
              {step.s === "importing" ? <><Loader2 className="animate-spin" /> Importing and checking, about half a minute</> : hasChanges(step.p) ? "Import" : "Nothing to import"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

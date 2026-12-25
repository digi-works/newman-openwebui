"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Circle, FileSpreadsheet, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SemesterCrumb } from "@/components/scheduling-ui";

const STEPS = ["Previous term data", "New term changes", "Build the draft", "Resolve clashes", "Answer pending questions", "Mark final and export"];

type Msg = { me?: boolean; body: React.ReactNode; actions?: { label: string; primary?: boolean; next?: boolean; href?: string }[] };

/** The scripted conversation the Course Scheduler worker will hold (preview). Each turn moves one step on. */
const SCRIPT: { step: number; msgs: Msg[] }[] = [
  { step: 0, msgs: [{ body: <><b>Step 1.</b> Upload your previous term&apos;s data, the J1 export of the term you want to roll over.</>, actions: [{ label: "Upload Fall 2026 J1 export", primary: true, next: true }] }] },
  { step: 1, msgs: [
    { me: true, body: <span className="inline-flex items-center gap-2"><FileSpreadsheet className="size-4" /> Fall_2026_J1_export.xlsx</span> },
    { body: <><b>Step 2.</b> Loaded Fall 2026. Now the new term&apos;s changes: upload a file, or type them here (courses to drop, courses to add, sections or capacities to change).</>, actions: [{ label: "Type the changes", primary: true, next: true }, { label: "Upload a file" }] },
  ] },
  { step: 2, msgs: [
    { me: true, body: "Drop ACC 310 and BIO 105. Add DS 201 Intro to Data Science with 2 sections, and AI 110." },
    { body: <><b>Step 3.</b> Rolling Fall 2026 into a Fall 2027 draft with your changes and checking it against the scheduling rules…<br />Draft <b>Fall 2027, Draft 1</b> is ready. <b>47 clashes</b>: 31 rooms, 12 instructors, 4 student groups.</>,
      actions: [{ label: "Fix all automatically", primary: true, next: true }, { label: "Go one by one" }, { label: "Open the draft", href: "/scheduling/overview" }] },
  ] },
  { step: 3, msgs: [
    { me: true, body: "Fix all automatically." },
    { body: <>Fixed 44 of 47 and saved it as <b>Draft 2</b>; Draft 1 is kept. 3 need someone&apos;s answer, so I added them to <b>Pending questions</b>:<ul className="ml-5 mt-1 list-disc"><li>Accounting: is ACC 220 fine on Monday at 10 AM?</li><li>Nursing: can the NUR 340 lab move to Thursday?</li><li>Chemistry and Physics: share SCI 210 on Fridays?</li></ul></>,
      actions: [{ label: "See pending questions", href: "/scheduling/overview" }, { label: "Accounting said yes", primary: true, next: true }] },
  ] },
  { step: 4, msgs: [
    { me: true, body: "Accounting is fine with it. Move ACC 220 from Tuesday to Monday 10 AM." },
    { body: <>Done, saved as <b>Draft 3</b>; Draft 2 is kept. No new clashes. 2 questions are still waiting.</>, actions: [{ label: "Mark Draft 3 final and export to J1", primary: true, next: true }] },
  ] },
  { step: 5, msgs: [{ body: <>Draft 3 is marked <b>final</b>. The J1 export is ready to download, and the timetable shows Draft 3.</>, actions: [{ label: "Open timetable", href: "/scheduling/timetable" }, { label: "Open overview", href: "/scheduling/overview" }] }] },
];

export function SchedulingAssistant({ term }: { term?: string | null }) {
  const [turn, setTurn] = useState(0);
  const shown = SCRIPT.slice(0, turn + 1);
  const step = SCRIPT[turn]!.step;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <SemesterCrumb term={term} />
        <h1 className="mt-1 flex items-center gap-2 text-3xl font-semibold tracking-tight"><Sparkles className="size-5 text-primary" /> Course Scheduler</h1>
        <p className="text-sm text-muted-foreground">The worker guides the scheduler through a new term step by step, like room booking in Calendar Hero. Preview: the conversation is scripted.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-[15rem_1fr]">
        <aside className="h-fit rounded-2xl border bg-card p-4">
          <h2 className="mb-3 text-sm font-medium">Steps</h2>
          <ol className="flex flex-col gap-2.5 text-sm">
            {STEPS.map((s, i) => (
              <li key={s} className={cn("flex items-center gap-2", i < step && "text-emerald-700 dark:text-emerald-400", i === step && "font-medium", i > step && "text-muted-foreground")}>
                {i < step ? <Check className="size-4" /> : <Circle className={cn("size-4", i === step && "fill-primary text-primary")} />} {i + 1}. {s}
              </li>
            ))}
          </ol>
        </aside>
        <section className="flex min-h-[32rem] flex-col rounded-2xl border bg-card p-4">
          <div className="flex flex-1 flex-col gap-3">
            {shown.flatMap((t, ti) => t.msgs.map((m, mi) => (
              <div key={`${ti}-${mi}`} className={cn("max-w-[80%] rounded-2xl px-4 py-2.5 text-sm", m.me ? "ml-auto bg-primary text-primary-foreground" : "bg-muted")}>
                <div>{m.body}</div>
                {m.actions && ti === turn && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.actions.map((a) => a.href
                      ? <Button key={a.label} size="sm" variant="outline" render={<Link href={a.href} />}>{a.label}</Button>
                      : <Button key={a.label} size="sm" variant={a.primary ? "default" : "outline"} disabled={!a.next} onClick={() => setTurn((x) => Math.min(x + 1, SCRIPT.length - 1))}>{a.label}</Button>)}
                  </div>
                )}
              </div>
            )))}
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-xl border px-3 py-2 text-sm text-muted-foreground">
            <span className="flex-1">Ask the Course Scheduler…</span>
            <Button size="sm" variant="ghost" onClick={() => setTurn(0)}>Start over</Button>
            <Send className="size-4" />
          </div>
        </section>
      </div>
    </div>
  );
}

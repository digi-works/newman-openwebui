"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImportTermButton } from "@/components/scheduling-import";
import { type Tab, TermBrowse } from "@/components/scheduling-term-browse";
import { campusTime } from "@/lib/campus-time";
import type { termData, TermSummary } from "@/lib/course-scheduling";
import { termName } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

type Props = ({ state: "off" | "empty" | "error" } | { state: "ok"; summary: TermSummary; data: Awaited<ReturnType<typeof termData>> })
  & { canImport: boolean; tab: Tab };

const when = (iso: string) => campusTime(iso, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** A number with what it counts, and a colour for real, guessed or missing. */
function Stat({ n, label, tone = "real", hint }: { n: number; label: string; tone?: "real" | "guessed" | "missing"; hint?: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className={cn("text-2xl font-semibold tabular-nums",
        tone === "guessed" && "text-blue-700 dark:text-blue-400", tone === "missing" && n > 0 && "text-amber-700 dark:text-amber-400")}>{n}</div>
      <div className="text-sm">{label}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Section({ title, blurb, children }: { title: string; blurb: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{blurb}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>
    </section>
  );
}

export function SchedulingTermView(props: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(props.tab);
  const header = (
    <div className="flex flex-wrap items-end gap-4">
      <div className="flex-1">
        <h1 className="text-2xl font-semibold tracking-tight">Term data</h1>
        <p className="text-sm text-muted-foreground">Newman&apos;s class list for the term: what is loaded, what is real, what is guessed and what is missing.</p>
      </div>
      {props.state === "ok" && props.summary.terms.length > 1 && (
        <select aria-label="Term" value={props.summary.term} onChange={(e) => router.push(`/scheduling/term?term=${encodeURIComponent(e.target.value)}`)}
          className="h-9 rounded-lg border bg-card px-3 text-sm">
          {props.summary.terms.map((t) => <option key={t} value={t}>{termName(t)}</option>)}
        </select>
      )}
      {props.canImport && <ImportTermButton />}
    </div>
  );

  if (props.state !== "ok") {
    const text = {
      off: "Course scheduling isn't connected.",
      error: "Couldn't reach the course scheduling data. Try again in a moment.",
      empty: "No term is loaded yet.",
    }[props.state];
    return <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">{header}<p className="rounded-2xl border bg-card px-6 py-10 text-center text-sm text-muted-foreground">{text}</p></div>;
  }

  const { summary: t } = props;
  const latest = t.imports[0];
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      {header}

      <div className="rounded-2xl border bg-card px-5 py-4 text-sm">
        <p>
          <span className="font-medium">{termName(t.term)}</span>
          <span className="text-muted-foreground"> · loaded from {latest.file ?? "the university's file"} on {when(latest.at)}{latest.by ? ` by ${latest.by}` : ""}.</span>
          {" "}<Link className="underline" href={`/scheduling/issues?run=${latest.runId}`}>See its issues</Link>
        </p>
        {t.imports.length > 1 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-muted-foreground">Earlier files of this term ({t.imports.length - 1})</summary>
            <ul className="mt-1 list-disc pl-5 text-muted-foreground">
              {t.imports.slice(1).map((i) => <li key={i.runId}>{i.label}: {i.file ?? "file"}, {when(i.at)}{i.by ? ` by ${i.by}` : ""}</li>)}
            </ul>
          </details>
        )}
        <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-foreground" />Real: from Newman&apos;s file</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-blue-600" />Guessed: a placeholder until Newman sends it</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full bg-amber-500" />Missing: someone needs to fill it in</span>
        </p>
      </div>

      <Section title="Classes" blurb="Every section Newman offers this term, and how it meets.">
        <Stat n={t.sections.offered} label="Sections offered" />
        <Stat n={t.sections.inPerson} label="In person" />
        <Stat n={t.sections.onlineLive + t.sections.online} label="Online" hint={`${t.sections.onlineLive} live, ${t.sections.online} in their own time`} />
        <Stat n={t.sections.arranged} label="Arranged" hint="Internships, applied lessons, clinicals" />
        {t.sections.dropped > 0 && <Stat n={t.sections.dropped} label="No longer offered" hint="Left out of the newest file" />}
      </Section>

      <Section title="Missing" blurb="Gaps in Newman's own file. The Issues page lists each one.">
        <Stat n={t.missing.instructor} label="No instructor" tone="missing" hint="Staff TBD" />
        <Stat n={t.missing.time} label="No time" tone="missing" hint="Need a set time but have none" />
        <Stat n={t.missing.room} label="No room" tone="missing" hint="Meet at a set time, no room named" />
      </Section>

      <Section title="Rooms and instructors" blurb="Names and who teaches what are real. Sizes, room types and loads are guessed from what the file shows.">
        <Stat n={t.rooms.used} label="Rooms in use" />
        <Stat n={t.rooms.guessed} label="Room sizes or types guessed" tone="guessed" />
        <Stat n={t.instructors.teaching} label="Instructors teaching" />
        <Stat n={t.instructors.guessedLoad} label="Maximum loads guessed" tone="guessed" />
      </Section>

      <Section title="Other guesses" blurb="Placeholders the checker treats with care: problems resting on them are listed under Guessed data, not as clashes.">
        <Stat n={t.instructors.availabilityMock} label="Availability made up" tone="guessed" hint={t.instructors.availabilityGiven ? `${t.instructors.availabilityGiven} given by instructors` : "None given by instructors yet"} />
        <Stat n={t.guessed.seatCaps} label="Seat limits guessed" tone="guessed" hint="Enrollment rounded up" />
        <Stat n={t.guessed.studentGroups} label="Student groups guessed" tone="guessed" hint="From program requirements" />
        <Stat n={t.guessed.labLinks} label="Lab to lecture links guessed" tone="guessed" />
      </Section>

      <TermBrowse tab={tab} runId={latest.runId} {...props.data} onTab={(v) => {
        setTab(v);
        window.history.replaceState(null, "", `/scheduling/term?${new URLSearchParams({ term: t.term, tab: v })}`);
      }} />
    </div>
  );
}

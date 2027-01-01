import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SchedulingTimetableView } from "@/components/scheduling-timetable-view";
import { listRuns, schedulingEnabled, semesters, timetableFor } from "@/lib/course-scheduling";
import { defaultRun } from "@/lib/scheduling-terms";
import { P } from "@/lib/permissions";
import { chosenSemester } from "@/lib/scheduling-semester";
import { schedulerApiEnabled } from "@/lib/scheduler-api";
import { can, requirePermission } from "@/lib/session";
import type { View } from "@/lib/timetable";

export const dynamic = "force-dynamic";

const VIEWS: View[] = ["room", "instructor", "subject", "group"];

async function load(wanted: number, view: View, choice: string | null, term?: string) {
  try {
    const [runs, sems] = await Promise.all([listRuns(), semesters()]);
    // a timetable asked for by a link wins; otherwise the term's approved draft or its starting point, never one picked elsewhere (NU-118)
    const t = term ?? runs[0]?.term ?? "";
    const final = Number((await cookies()).get(`scheduling-final-${t}`)?.value) || null;   // marked final on the Dashboard
    const run = runs.find((r) => r.id === wanted) ?? defaultRun(runs, t, final) ?? runs[0];
    if (!run) return { state: "empty" as const };
    return { state: "ok" as const, runs, run, semesters: sems, view, choice, ...(await timetableFor(run.id)) };
  } catch (e) {
    console.error("scheduling timetable", (e as Error).message);
    return { state: "error" as const };
  }
}

export default async function SchedulingTimetablePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const q = await searchParams;
  const view = VIEWS.includes(q.view as View) ? (q.view as View) : "room";
  const data = schedulingEnabled() ? await load(Number(q.run), view, q.key ?? null, q.term ?? await chosenSemester()) : { state: "off" as const };
  const canMove = can(user, P.schedulingManage) && schedulerApiEnabled();
  return <div className="p-4 md:p-8"><SchedulingTimetableView {...data} {...(data.state === "ok" ? { canMove } : {})} /></div>;
}

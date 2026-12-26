import { redirect } from "next/navigation";
import { SchedulingOverview } from "@/components/scheduling-overview";
import { listRuns, schedulingEnabled, semesters, termSummary } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { chosenSemester } from "@/lib/scheduling-semester";
import { schedulerApiEnabled } from "@/lib/scheduler-api";
import { can, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

async function load(term?: string) {
  try {
    const [sems, all] = await Promise.all([semesters(), listRuns()]);
    // a semester picked whose file isn't imported yet: say so, with the picker still there (and Plan next term, to start it)
    if (term && !sems.some((x) => x.id === term && x.imported)) return { state: "no-file" as const, term, semesters: sems, allRuns: all };
    const summary = await termSummary(term);
    if (!all.length || !summary) return { state: "empty" as const, semesters: sems, allRuns: all };
    return { state: "ok" as const, runs: all.filter((r) => r.term === summary.term), allRuns: all, summary, semesters: sems };
  } catch (e) {
    console.error("scheduling overview", (e as Error).message);
    return { state: "error" as const };
  }
}

/** Scheduling > Overview (screen 1): where the term stands, step by step, with every timetable and draft, and the first actions. */
export default async function SchedulingOverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const q = await searchParams;
  const canManage = can(user, P.schedulingManage) && schedulerApiEnabled();
  const data = schedulingEnabled() ? await load(q.term ?? await chosenSemester()) : { state: "off" as const };
  return <div className="p-4 md:p-8"><SchedulingOverview {...data} canManage={canManage} /></div>;
}

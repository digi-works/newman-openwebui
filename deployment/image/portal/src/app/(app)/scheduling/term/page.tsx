import { redirect } from "next/navigation";
import { SchedulingTermView } from "@/components/scheduling-term-view";
import { schedulingEnabled, semesters, termData, termSummary } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { campusDate } from "@/lib/campus-time";
import { defaultTerm } from "@/lib/scheduling-terms";
import { schedulerApiEnabled } from "@/lib/scheduler-api";
import { can, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

async function load(asked: string | undefined) {
  try {
    const sems = await semesters();
    const summary = await termSummary(asked ?? defaultTerm(sems, campusDate()));
    if (!summary) return { state: "empty" as const, semesters: sems };
    return { state: "ok" as const, summary, semesters: sems, data: await termData(summary.term, summary.imports[0].runId) };
  } catch (e) {
    console.error("scheduling term data", (e as Error).message);
    return { state: "error" as const };
  }
}

/** Scheduling > Term data (screen 2 of the plan): what is loaded for the term, with gaps and guesses marked, and Import. */
export default async function SchedulingTermPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const q = await searchParams;
  const tab = q.tab === "rooms" || q.tab === "instructors" ? q.tab : "classes";
  const data = schedulingEnabled() ? await load(q.term) : { state: "off" as const };
  const canImport = can(user, P.schedulingManage) && schedulerApiEnabled();
  return <div className="p-4 md:p-8"><SchedulingTermView {...data} canImport={canImport} tab={tab} /></div>;
}

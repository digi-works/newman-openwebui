import { redirect } from "next/navigation";
import { SchedulingTermView } from "@/components/scheduling-term-view";
import { schedulingEnabled, termSummary } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { schedulerApiEnabled } from "@/lib/scheduler-api";
import { can, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

async function load(term: string | undefined) {
  try {
    const summary = await termSummary(term);
    return summary ? { state: "ok" as const, summary } : { state: "empty" as const };
  } catch (e) {
    console.error("scheduling term data", (e as Error).message);
    return { state: "error" as const };
  }
}

/** Scheduling > Term data (screen 2 of the plan): what is loaded for the term, with gaps and guesses marked, and Import. */
export default async function SchedulingTermPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const data = schedulingEnabled() ? await load((await searchParams).term) : { state: "off" as const };
  const canImport = can(user, P.schedulingManage) && schedulerApiEnabled();
  return <div className="p-4 md:p-8"><SchedulingTermView {...data} canImport={canImport} /></div>;
}

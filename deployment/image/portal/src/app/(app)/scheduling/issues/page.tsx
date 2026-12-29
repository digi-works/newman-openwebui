import { redirect } from "next/navigation";
import { SchedulingIssuesView } from "@/components/scheduling-issues-view";
import { issuesFor, listRuns, offeredCount, schedulingEnabled, semesters } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { chosenSemester } from "@/lib/scheduling-semester";
import { schedulerApiEnabled } from "@/lib/scheduler-api";
import { can, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

type Loaded = Awaited<ReturnType<typeof load>>;

/** The runs, the chosen one and its findings; "error" when the course scheduling database can't be reached. */
async function load(wanted: number, term?: string) {
  try {
    const [runs, sems] = await Promise.all([listRuns(), semesters()]);
    const inTerm = runs.filter((r) => r.term === term);
    const run = runs.find((r) => r.id === wanted) ?? inTerm.find((r) => r.checked) ?? inTerm[0] ?? runs.find((r) => r.checked) ?? runs[0];
    if (!run) return { state: "empty" as const };
    const [issues, classes] = await Promise.all([issuesFor(run.id), offeredCount(run.term)]);
    return { state: "ok" as const, runs, run, semesters: sems, classes, ...issues };
  } catch (e) {
    console.error("scheduling issues", (e as Error).message);
    return { state: "error" as const };
  }
}

export default async function SchedulingIssuesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const q = await searchParams;
  const data: Loaded | { state: "off" } = schedulingEnabled() ? await load(Number(q.run), q.term ?? await chosenSemester()) : { state: "off" };
  const canGenerate = can(user, P.schedulingManage) && schedulerApiEnabled();
  return <div className="p-4 md:p-8"><SchedulingIssuesView {...data} {...(data.state === "ok" ? { canGenerate } : {})} /></div>;
}

import { redirect } from "next/navigation";
import { SchedulingAssistant } from "@/components/scheduling-assistant";
import { schedulingEnabled, termSummary } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { chosenSemester } from "@/lib/scheduling-semester";
import { requirePermission } from "@/lib/session";

/** Scheduling > Course Scheduler (preview): the guided chat the worker will run. Scripted for now; nothing is changed. */
export default async function SchedulingAssistantPage() {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const term = schedulingEnabled() ? await termSummary(await chosenSemester()).then((t) => t?.term ?? null).catch(() => null) : null;
  return <div className="p-4 md:p-8"><SchedulingAssistant term={term} /></div>;
}

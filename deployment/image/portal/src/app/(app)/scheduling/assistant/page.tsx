import { redirect } from "next/navigation";
import { SchedulingAssistant } from "@/components/scheduling-assistant";
import { P } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";

/** Scheduler > Scheduler chat (preview): the guided chat the worker will run. Scripted for now; nothing is changed. */
export default async function SchedulingAssistantPage() {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  return <div className="p-4 md:p-8"><SchedulingAssistant /></div>;
}

import { redirect } from "next/navigation";
import { SchedulingAssistant } from "@/components/scheduling-assistant";
import { P } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";

/** Scheduler > Scheduler chat (preview): the guided chat the worker will run. Scripted for now; nothing is changed. */
export default async function SchedulingAssistantPage({ searchParams }: { searchParams: Promise<{ session?: string; new?: string }> }) {
  const user = await requirePermission(P.schedulingView);
  if (!user) redirect("/");
  const q = await searchParams;
  const session = q.session && /^[\w-]{1,40}$/.test(q.session) ? q.session : undefined;
  // a new key for each session asked for, so following a link from Recent chats opens that session
  return <div className="p-4 md:p-8"><SchedulingAssistant key={session ?? (q.new ? "new" : "latest")} who={user.id} session={session} fresh={q.new === "1"} /></div>;
}

import { HistoryTabs } from "@/components/history-tabs";
import { listAgents } from "@/lib/api";
import { schedulingEnabled, schedulingHistory } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import type { Activity } from "@/lib/scheduling-activity";
import { can, getSessionUser } from "@/lib/session";

/** Your conversations, and for people who can see course scheduling, who did what there. */
async function scheduling(): Promise<{ items: Activity[]; state: "ok" | "off" | "error" } | null> {
  if (!can(await getSessionUser(), P.schedulingView)) return null;
  if (!schedulingEnabled()) return { items: [], state: "off" };
  try {
    return { items: await schedulingHistory(), state: "ok" };
  } catch (e) {
    console.error("scheduling history failed", (e as Error).message);
    return { items: [], state: "error" };
  }
}

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [agents, sched, q] = await Promise.all([listAgents(), scheduling(), searchParams]);
  return (
    <div className="p-4 md:p-8">
      <HistoryTabs agents={agents} scheduling={sched} tab={q.tab === "scheduling" ? "scheduling" : "conversations"} />
    </div>
  );
}

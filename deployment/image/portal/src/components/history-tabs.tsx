"use client";

import { useState } from "react";
import { HistoryList } from "@/components/history-list";
import { SchedulingHistory } from "@/components/scheduling-history";
import { SegmentedTabs } from "@/components/segmented-tabs";
import type { Activity } from "@/lib/scheduling-activity";
import type { Agent } from "@/lib/types";

type Tab = "conversations" | "scheduling";

/** History: your conversations, and (for people who can see course scheduling) who did what there. */
export function HistoryTabs({ agents, scheduling, tab }: {
  agents: Agent[]; tab: Tab; scheduling: { items: Activity[]; state: "ok" | "off" | "error" } | null;
}) {
  const [current, setCurrent] = useState<Tab>(scheduling ? tab : "conversations");
  const pick = (v: string) => {
    setCurrent(v as Tab);
    window.history.replaceState(null, "", v === "scheduling" ? "/history?tab=scheduling" : "/history");
  };
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">History</h1>
          <p className="text-muted-foreground">
            {current === "scheduling" ? "Who did what in course scheduling: imports, drafts, edits and approvals." : "Your past conversations with agents."}
          </p>
        </div>
        {scheduling && (
          <SegmentedTabs label="History of" value={current} onChange={pick}
            items={[{ value: "conversations", label: "Conversations" }, { value: "scheduling", label: "Course scheduling", count: scheduling.items.length || undefined }]} />
        )}
      </div>
      {current === "scheduling" && scheduling ? <SchedulingHistory items={scheduling.items} state={scheduling.state} /> : <HistoryList agents={agents} embedded />}
    </div>
  );
}

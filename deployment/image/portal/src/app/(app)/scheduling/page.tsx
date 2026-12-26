import { redirect } from "next/navigation";

/** Scheduling opens on the Overview: drafts, their status and the term's dashboard. */
export default function SchedulingPage() {
  redirect("/scheduling/overview");
}

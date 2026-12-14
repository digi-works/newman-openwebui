import { schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { applyChange, SchedulerError, tryChange } from "@/lib/scheduler-api";
import { parseChanges } from "@/lib/scheduling-fix";
import { can, getSessionUser } from "@/lib/session";

export const maxDuration = 150;

/**
 * Try or apply one suggested fix to a timetable. Needs "See course scheduling" and "Make timetable drafts".
 *   { action: "try",   changes }          what it would do, checked now; nothing is saved
 *   { action: "apply", changes, reason }  saves the timetable with the change as a new draft; this timetable stays as it is
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView) || !can(user, P.schedulingManage)) return Response.json({ error: "You can't change timetables." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "Course scheduling isn't connected." }, { status: 503 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return Response.json({ error: "No such timetable." }, { status: 404 });

  const b = (await req.json().catch(() => ({}))) as { action?: unknown; changes?: unknown; reason?: unknown };
  const changes = parseChanges(b.changes);
  if (b.action !== "try" && b.action !== "apply") return Response.json({ error: "Choose Try or Apply." }, { status: 400 });
  if (!changes) return Response.json({ error: "That fix isn't one the page can send." }, { status: 400 });
  const reason = typeof b.reason === "string" ? b.reason.slice(0, 300) : "";

  try {
    return Response.json(b.action === "try" ? await tryChange(id, changes) : await applyChange(id, changes, reason, user.email));
  } catch (e) {
    if (e instanceof SchedulerError) return Response.json({ error: e.message }, { status: e.status >= 500 ? 502 : e.status });
    console.error("scheduling fix failed", b.action, (e as Error).message);
    return Response.json({ error: "Could not do that." }, { status: 502 });
  }
}

import { schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { moveOptions, SchedulerError } from "@/lib/scheduler-api";
import { can, getSessionUser } from "@/lib/session";

const SECTION = /^[\w.:\- ]{1,80}$/;

/**
 * Moving a class by hand: GET ?section=2026FA-ACCT2113-B gives the times and rooms that make sense for it in this timetable, and which are
 * busy. Saves nothing; the move itself is tried and saved through the fix route. Needs "See course scheduling" and "Make timetable drafts".
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView) || !can(user, P.schedulingManage)) return Response.json({ error: "You can't change timetables." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "Course scheduling isn't connected." }, { status: 503 });
  const id = Number((await ctx.params).id);
  const section = new URL(req.url).searchParams.get("section") ?? "";
  if (!Number.isInteger(id) || id < 1 || !SECTION.test(section)) return Response.json({ error: "No such class." }, { status: 404 });
  try {
    return Response.json(await moveOptions(id, section));
  } catch (e) {
    if (e instanceof SchedulerError) return Response.json({ error: e.message }, { status: e.status >= 500 ? 502 : e.status });
    console.error("scheduling move options failed", (e as Error).message);
    return Response.json({ error: "Could not load the options." }, { status: 502 });
  }
}

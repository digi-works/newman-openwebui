import { schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { rollover, SchedulerError } from "@/lib/scheduler-api";
import { can, getSessionUser } from "@/lib/session";

export const maxDuration = 180;

/**
 * Plan next term: carry one timetable into a term that has none yet. Needs "See course scheduling" and "Make timetable drafts".
 * { fromRun, term, plan, mode: "preview" }  what would happen; nothing is saved
 * { fromRun, term, plan, mode: "start" }    saves the new term's starting timetable and a first draft made from it (about a minute)
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView) || !can(user, P.schedulingManage)) return Response.json({ error: "You can't plan terms." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "Course scheduling isn't connected." }, { status: 503 });

  const b = (await req.json().catch(() => ({}))) as { fromRun?: unknown; term?: unknown; mode?: unknown; plan?: Record<string, unknown> };
  const fromRun = Number(b.fromRun);
  if (!Number.isInteger(fromRun) || fromRun < 1) return Response.json({ error: "Choose the timetable to start from." }, { status: 400 });
  if (typeof b.term !== "string" || !/^\d{4}(FA|SP|SU)$/.test(b.term)) return Response.json({ error: "Choose the term to plan." }, { status: 400 });
  if (b.mode !== "preview" && b.mode !== "start") return Response.json({ error: "Choose preview or start." }, { status: 400 });
  const p = b.plan ?? {};
  const low = Number(p.low_enrolment ?? 5);
  const plan = {
    keep: p.keep !== false, student_clashes: p.student_clashes !== false, preferences: p.preferences !== false,
    low_enrolment: Number.isInteger(low) && low >= 0 && low <= 100 ? low : 5,
  };
  try {
    return Response.json(b.mode === "preview"
      ? await rollover(fromRun, b.term, plan, user.email, true)
      : await rollover(fromRun, b.term, plan, user.email, false));
  } catch (e) {
    if (e instanceof SchedulerError) return Response.json({ error: e.message }, { status: e.status >= 500 ? 502 : e.status });
    console.error("rollover failed", b.mode, (e as Error).message);
    return Response.json({ error: "Could not plan the term." }, { status: 502 });
  }
}

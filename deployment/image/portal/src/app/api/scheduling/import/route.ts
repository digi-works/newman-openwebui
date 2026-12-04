import { schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { importTerm, SchedulerError } from "@/lib/scheduler-api";
import { can, getSessionUser } from "@/lib/session";

export const maxDuration = 180;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Import the university's section list for one term (the .xlsx export). Needs "See course scheduling" and "Make timetable drafts".
 * Form data: file, and mode = "preview" (what it would change; nothing is saved) or "import" (saved as a new original timetable of its
 * term; every timetable already there stays).
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView) || !can(user, P.schedulingManage)) return Response.json({ error: "You can't import term files." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "Course scheduling isn't connected." }, { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) return Response.json({ error: "The file is larger than 10 MB." }, { status: 413 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const mode = form?.get("mode");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Choose the term's .xlsx file." }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name)) return Response.json({ error: "Choose an Excel .xlsx file (the university's section list)." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "The file is larger than 10 MB." }, { status: 413 });
  if (mode !== "preview" && mode !== "import") return Response.json({ error: "Choose preview or import." }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.replace(/[^\w .()-]/g, "_").slice(0, 120);
  try {
    return Response.json(mode === "preview" ? await importTerm(bytes, name, user.email, true) : await importTerm(bytes, name, user.email, false));
  } catch (e) {
    if (e instanceof SchedulerError) return Response.json({ error: e.message }, { status: e.status >= 500 ? 502 : e.status });
    console.error("term import failed", mode, (e as Error).message);
    return Response.json({ error: "Could not import the file." }, { status: 502 });
  }
}

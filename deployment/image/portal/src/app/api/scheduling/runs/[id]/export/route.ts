import { EXPORT_FORMATS, type ExportFormat, exportTimetable, schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { can, getSessionUser } from "@/lib/session";
import type { View } from "@/lib/timetable";

const VIEWS: View[] = ["room", "instructor", "subject", "group"];

/**
 * Download one timetable (a draft, or the one as run). Needs "See course scheduling".
 *   ?format=pdf | xlsx | docx | csv | ics    (default csv, the original "Download for Excel")
 *   &scope=all                               every section (default)
 *   &scope=view&view=room&key=BGSC-BG104     what the Timetable page shows for one room, instructor, subject or student group
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView)) return Response.json({ error: "You can't see course scheduling." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "Course scheduling isn't connected." }, { status: 503 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return Response.json({ error: "No such timetable." }, { status: 404 });

  const q = new URL(req.url).searchParams;
  const format = (q.get("format") ?? "csv") as ExportFormat;
  if (!EXPORT_FORMATS.includes(format)) return Response.json({ error: "Choose PDF, Excel, Word, CSV or Calendar." }, { status: 400 });
  const scope = q.get("scope") === "view" ? "view" : "all";
  const view = q.get("view") as View | null, key = q.get("key")?.slice(0, 200) ?? undefined;
  if (scope === "view" && (!view || !VIEWS.includes(view) || !key)) return Response.json({ error: "Choose a room, instructor, subject or student group first." }, { status: 400 });

  try {
    const out = await exportTimetable(id, { format, scope, view: view ?? undefined, key, by: user.email });
    if (!out) return Response.json({ error: scope === "view" ? "Nothing in this timetable for that choice." : "No such timetable." }, { status: 404 });
    // the name is ASCII (baseName keeps letters, digits, _ and -), so it needs no encoding
    return new Response(typeof out.body === "string" ? out.body : new Uint8Array(out.body), {
      headers: { "Content-Type": out.type, "Content-Disposition": `attachment; filename="${out.name}"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    console.error("timetable export failed", format, (e as Error).message);
    return Response.json({ error: "Could not make the file." }, { status: 502 });
  }
}

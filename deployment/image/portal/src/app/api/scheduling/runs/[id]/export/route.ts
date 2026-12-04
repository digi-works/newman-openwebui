import { EXPORT_FORMATS, type ExportFormat, type ExportItem, exportBundle, exportTimetable, MAX_EXPORT_FILES, schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { can, getSessionUser } from "@/lib/session";
import type { View } from "@/lib/timetable";

const VIEWS: View[] = ["room", "instructor", "subject", "group"];
const PLURAL: Record<View, string> = { room: "Rooms", instructor: "Instructors", subject: "Subjects", group: "Student-groups" };

async function allowed() {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return { error: Response.json({ error: "Please sign in again." }, { status: 401 }) };
  if (!can(user, P.schedulingView)) return { error: Response.json({ error: "You can't see course scheduling." }, { status: 403 }) };
  if (!schedulingEnabled()) return { error: Response.json({ error: "Course scheduling isn't connected." }, { status: 503 }) };
  return { user };
}

const send = (out: { name: string; type: string; body: string | Buffer }) =>
  // the name is ASCII (baseName keeps letters, digits, _ and -), so it needs no encoding
  new Response(typeof out.body === "string" ? out.body : new Uint8Array(out.body), {
    headers: { "Content-Type": out.type, "Content-Disposition": `attachment; filename="${out.name}"`, "Cache-Control": "no-store" },
  });

/**
 * Download one timetable (a draft, or the one as run). Needs "See course scheduling".
 *   ?format=pdf | xlsx | docx | csv | ics    (default csv, the original "Download for Excel")
 *   &scope=all                               every section (default)
 *   &scope=view&view=room&key=BGSC-BG104     what the Timetable page shows for one room, instructor, subject or student group
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user, error } = await allowed();
  if (error) return error;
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
    return send(out);
  } catch (e) {
    console.error("timetable export failed", format, (e as Error).message);
    return Response.json({ error: "Could not make the file." }, { status: 502 });
  }
}

/**
 * Several files at once, as one .zip (or the file itself when there is only one). Needs "See course scheduling".
 *   { formats: ["pdf", "xlsx"], scope: "all" }                                       the whole timetable
 *   { formats: [...], scope: "view", view: "room", keys: ["DEMAT-D242", "BGSC-BG104"] }  each room (instructor, subject, group) ticked
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user, error } = await allowed();
  if (error) return error;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return Response.json({ error: "No such timetable." }, { status: 404 });

  const b = (await req.json().catch(() => ({}))) as { formats?: unknown; scope?: unknown; view?: unknown; keys?: unknown };
  const formats = Array.isArray(b.formats) ? [...new Set(b.formats)].filter((f): f is ExportFormat => EXPORT_FORMATS.includes(f as ExportFormat)) : [];
  if (!formats.length || formats.length !== (b.formats as unknown[]).length) return Response.json({ error: "Tick at least one format." }, { status: 400 });
  let items: ExportItem[] = [{ scope: "all" }], zipName = "Whole";
  if (b.scope === "view") {
    const view = b.view as View;
    const keys = Array.isArray(b.keys) ? [...new Set(b.keys)].filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 200) : [];
    if (!VIEWS.includes(view) || !keys.length) return Response.json({ error: "Tick at least one room, instructor, subject or student group." }, { status: 400 });
    items = keys.map((key) => ({ scope: "view", view, key }));
    zipName = keys.length === 1 ? keys[0] : `${PLURAL[view]}-${keys.length}`;
  } else if (b.scope !== "all") {
    return Response.json({ error: "Choose what to export." }, { status: 400 });
  }
  if (items.length * formats.length > MAX_EXPORT_FILES) {
    return Response.json({ error: `That would be ${items.length * formats.length} files; choose at most ${MAX_EXPORT_FILES} at once.` }, { status: 400 });
  }

  try {
    const out = await exportBundle(id, { formats, items, zipName, by: user!.email });
    if (!out) return Response.json({ error: "Nothing in this timetable for those choices." }, { status: 404 });
    return send(out);
  } catch (e) {
    console.error("timetable export failed", formats.join(","), (e as Error).message);
    return Response.json({ error: "Could not make the files." }, { status: 502 });
  }
}

import { schedulingEnabled } from "@/lib/course-scheduling";
import { P } from "@/lib/permissions";
import { can, getSessionUser } from "@/lib/session";
import { baseName, termName } from "@/lib/timetable-export";
import { plainPdf, plainXlsx } from "@/lib/timetable-formats";

const MAX_ROWS = 5000, MAX_COLS = 20, MAX_CELL = 300;

/**
 * Term data's Export button (NU-112): the Classes table exactly as filtered and laid out on screen, as Excel or PDF with Newman's logo.
 * CSV is made in the browser. Needs "See the Scheduler". Body: { term: "2026FA", format: "xlsx" | "pdf", records: [[header...], [row...], ...] }
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user || user.mustChangePassword) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, P.schedulingView)) return Response.json({ error: "You can't see the Scheduler." }, { status: 403 });
  if (!schedulingEnabled()) return Response.json({ error: "The Scheduler isn't connected." }, { status: 503 });

  const b = (await req.json().catch(() => ({}))) as { term?: unknown; format?: unknown; records?: unknown };
  const term = typeof b.term === "string" && /^\d{4}[A-Z]{2}$/.test(b.term) ? b.term : null;
  if (!term || (b.format !== "xlsx" && b.format !== "pdf")) return Response.json({ error: "Choose Excel or PDF." }, { status: 400 });
  const ok = Array.isArray(b.records) && b.records.length >= 1 && b.records.length <= MAX_ROWS + 1
    && b.records.every((r) => Array.isArray(r) && r.length >= 1 && r.length <= MAX_COLS && r.every((v) => typeof v === "string"));
  if (!ok) return Response.json({ error: "Nothing to export." }, { status: 400 });
  const records = (b.records as string[][]).map((r) => r.map((v) => v.slice(0, MAX_CELL)));

  const stamp = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" });
  const rows = records.length - 1;
  const table = { title: `Classes (${termName(term)})`, subtitle: `${rows} class${rows === 1 ? "" : "es"}  ·  Exported ${stamp} by ${user.email}`, records };
  try {
    const body = b.format === "xlsx" ? await plainXlsx(table) : await plainPdf(table);
    const name = `${baseName("Classes", termName(term))}.${b.format}`;
    const type = b.format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf";
    return new Response(new Uint8Array(body), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("term data export failed", b.format, (e as Error).message);
    return Response.json({ error: "Could not make the file." }, { status: 502 });
  }
}

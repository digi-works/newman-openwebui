"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { MoveOptions } from "@/lib/scheduler-api";
import { moveChanges, problemText, triedText } from "@/lib/scheduling-fix";
import { sectionName } from "@/lib/scheduling-issues";
import { time12 } from "@/lib/timetable";
import { cn } from "@/lib/utils";

const DAY: Record<string, string> = { M: "Mon", T: "Tue", W: "Wed", R: "Thu", F: "Fri", S: "Sat", U: "Sun" };
/** "MWF 09:00-09:50" -> "Mon Wed Fri 9:00 AM to 9:50 AM" */
const slotText = (label: string) => {
  const [days, span] = label.split(" ");
  const [a, b] = (span ?? "").split("-");
  return `${(days ?? "").split("").map((d) => DAY[d] ?? d).join(" ")} ${time12(a ?? "")} to ${time12(b ?? "")}`;
};

/** The building part of a room id: "BGSC-BG105" -> "BGSC". */
const building = (roomId: string) => roomId.split("-")[0] ?? roomId;

type Show = "available" | "all";
const SHOW: { value: Show; label: string }[] = [{ value: "available", label: "Available" }, { value: "all", label: "All" }];

/** Available / All rooms, with counts. */
function ShowFilter({ value, onChange, counts }: { value: Show; onChange: (v: Show) => void; counts: Record<Show, number> }) {
  return (
    <div role="radiogroup" className="flex gap-1">
      {SHOW.map((x) => (
        <button key={x.value} role="radio" aria-checked={value === x.value} onClick={() => onChange(x.value)}
          className={cn("rounded-full border px-2.5 py-0.5 text-xs", value === x.value ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:bg-muted")}>
          {x.label} <span className="tabular-nums opacity-70">{counts[x.value]}</span>
        </button>
      ))}
    </div>
  );
}

type Tried = { ok: boolean; added: { rule: string; sections: string[] }[]; removed: { rule: string; sections: string[] }[] };

/**
 * Screen 7, moving a class by hand. Only sensible times and rooms are offered; busy ones are marked. Check tries the move against the whole
 * timetable and saves nothing; Save keeps this timetable as it is and saves the move as a new draft, with the reason, and only if it adds no problem.
 * Give it a new key for each class, so it starts fresh.
 */
export function MoveClassDialog({ runId, sectionId, title, onClose }: { runId: number; sectionId: string | null; title: string; onClose: () => void }) {
  const router = useRouter();
  const [opts, setOpts] = useState<MoveOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"try" | "apply" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showRooms, setShowRooms] = useState<Show>("available");

  useEffect(() => {
    if (!sectionId) return;
    let live = true;
    fetch(`/api/scheduling/runs/${runId}/options?section=${encodeURIComponent(sectionId)}`)
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok) { setError(body.error ?? "Could not load the options."); return; }
        const o = body as MoveOptions;
        setOpts(o);
        if (o.movable) { setSlot(o.slot_id); setRoom(o.room_id); }
      })
      .catch(() => live && setError("Could not load the options."));
    return () => { live = false; };
  }, [runId, sectionId]);

  const o = opts && opts.movable ? opts : null;
  const changed = !!o && (slot !== o.slot_id || room !== o.room_id);
  const pickedRoom = o?.rooms.find((r) => r.room_id === room);
  const roomBusy = !!(pickedRoom && slot && pickedRoom.busy_at.includes(slot));
  // by building, then room number (BGSC-BG104, BGSC-BG105, … ECK-EH118 …)
  const rooms = useMemo(() => [...(o?.rooms ?? [])].sort((a, b) => a.room_id.localeCompare(b.room_id, undefined, { numeric: true })), [o]);
  const timeFree = (t: { instructor_busy_with: string[] }) => t.instructor_busy_with.length === 0;
  const roomFree = (x: (typeof rooms)[number]) => x.fits && !(slot && x.busy_at.includes(slot));

  async function send(action: "try" | "apply") {
    if (!o || !slot) return;
    setBusy(action); setMsg(null);
    const res = await fetch(`/api/scheduling/runs/${runId}/fix`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, changes: moveChanges(o, slot, room), reason: reason.trim() || `Moved ${sectionName(o.section_id)} by hand.` }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (!res || !res.ok) {
      const added = Array.isArray(out.added) ? ` It would add ${out.added.map(problemText).join("; ")}.` : "";
      setMsg({ ok: false, text: (out.error ?? "That did not work.") + added });
      return;
    }
    if (action === "try") { setMsg({ ok: (out as Tried).ok, text: triedText(out as Tried) }); return; }
    setMsg({ ok: true, text: `Saved as a new draft with ${out.summary.real_clashes} real clashes. Opening it…` });
    router.push(`/scheduling/timetable?run=${out.run_id}`);
    router.refresh();
    onClose();
  }

  return (
    <Dialog open={!!sectionId} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="flex max-h-[90svh] flex-col gap-4 overflow-y-auto sm:max-w-2xl">
        <div>
          <DialogTitle className="text-xl font-semibold">Move {sectionId ? sectionName(sectionId) : ""}</DialogTitle>
          <DialogDescription>{title}. Pick a new time or room. This timetable stays as it is; the move is saved as a new draft.</DialogDescription>
        </div>

        {!opts && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Finding sensible times and rooms…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {opts && !opts.movable && <p className="text-sm text-muted-foreground">{opts.why}</p>}

        {o && (
          <>
            {o.members.length > 1 && <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-800 dark:bg-violet-950/40 dark:text-violet-300">Taught together with {o.members.filter((m) => m !== o.section_id).map(sectionName).join(", ")}: they move as one class.</p>}

            <section>
              <h3 className="mb-1.5 text-sm font-medium">Time <span className="font-normal text-muted-foreground">(same pattern, when the instructor is free)</span></h3>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {o.times.filter((t) => timeFree(t) || t.current).map((t) => (
                  <button key={t.slot_id} onClick={() => { setSlot(t.slot_id); setMsg(null); }}
                    className={cn("rounded-lg border px-3 py-2 text-left text-sm", slot === t.slot_id ? "border-primary bg-primary/5" : "hover:bg-muted")}>
                    <div className="flex items-center gap-2">{slotText(t.label)}{t.current && <span className="text-xs text-muted-foreground">(now)</span>}</div>
                  </button>
                ))}
              </div>
            </section>

            {o.room_type && (
              <section>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">Room <span className="font-normal text-muted-foreground">({o.room_type.replace("_", " ")} rooms, {o.seats} seats needed)</span></h3>
                  <ShowFilter value={showRooms} onChange={setShowRooms} counts={{ available: rooms.filter(roomFree).length, all: rooms.length }} />
                </div>
                {(() => {
                  const shown = rooms.filter((x) => showRooms === "all" || roomFree(x) || x.current || x.room_id === room);
                  const buildings = [...new Set(shown.map((x) => building(x.room_id)))];
                  if (!shown.length) return <p className="text-sm text-muted-foreground">No free room of this type then. Try another time.</p>;
                  return (
                    <div className="space-y-3">
                      {buildings.map((bld) => (
                        <div key={bld}>
                          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{bld}</p>
                          <div className="grid gap-1.5 sm:grid-cols-3">
                            {shown.filter((x) => building(x.room_id) === bld).map((r) => {
                    const taken = !!slot && r.busy_at.includes(slot);
                    return (
                      <button key={r.room_id} onClick={() => { setRoom(r.room_id); setMsg(null); }}
                        className={cn("rounded-lg border px-3 py-2 text-left text-sm", room === r.room_id ? "border-primary bg-primary/5" : "hover:bg-muted", (!r.fits || taken) && room !== r.room_id && "opacity-60")}>
                        <div className="font-mono text-xs font-semibold">{r.room_id}{r.current && <span className="ml-1 font-sans font-normal text-muted-foreground">(now)</span>}</div>
                        <div className="text-xs text-muted-foreground">{r.capacity} seats</div>
                        {taken && <div className="text-xs text-red-700 dark:text-red-400">{r.busy_with?.[slot!]?.length ? `In use: ${r.busy_with[slot!]!.map(sectionName).join(", ")}` : "Busy then"}</div>}
                        {!r.fits && <div className="text-xs text-red-700 dark:text-red-400">Too small</div>}
                      </button>
                    );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </section>
            )}

            {changed && (roomBusy || (pickedRoom && !pickedRoom.fits)) ? (
              <p className="flex items-start gap-2 rounded-lg border border-amber-600/30 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> This choice looks like it causes a problem. Check it to see exactly what.
              </p>
            ) : null}

            <label className="text-sm">
              <span className="mb-1 block font-medium">Reason <span className="font-normal text-muted-foreground">(shown with the change on review)</span></span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Instructor asked to move it to Monday"
                className="h-9 w-full rounded-lg border bg-card px-3 text-sm" />
            </label>

            {msg && <p role={msg.ok ? "status" : "alert"} className={cn("flex items-start gap-1.5 text-sm", msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{msg.ok && <Check className="mt-0.5 size-4 shrink-0" />}{msg.text}</p>}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="outline" disabled={!changed || !!busy} onClick={() => void send("try")} title="Check it against the whole timetable now. Saves nothing.">
                {busy === "try" ? <Loader2 className="animate-spin" /> : null} Check
              </Button>
              <Button disabled={!changed || !!busy} onClick={() => void send("apply")} title="Save the timetable with this move as a new draft. Refused if it adds a problem.">
                {busy === "apply" ? <Loader2 className="animate-spin" /> : null} Save as new draft
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

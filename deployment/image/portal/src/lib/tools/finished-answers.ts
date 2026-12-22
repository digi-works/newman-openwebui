import { weekdayOf } from "../campus-time";
import { getRooms, roomState, searchAvailable, type Actor } from "../booking-service";
import type { Room } from "../rooms";
import { roomFormEmbed, roomResultsEmbed } from "./embeds";
import type { Args, ToolDef } from "./registry";
import { findRooms, listRoomsAnswer, roomCheckAnswer, roomNames } from "./room-lookup";

/**
 * A runtime without tool modules of its own (Strands) gets from the gateway what the Open WebUI tool modules make from the same data: the forms and
 * room lists as embeds, and the same plain answers (aws/owui-tools/*.py). So both runtimes see the same words and follow the same rules.
 * Writes are not here: their "prepared, press Confirm" answer is already the gateway's own.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const SHOWN_STATUS: Record<string, string> = { Tentative: "Waiting" };

type Booking = { ref: string; date: string; start: string; end: string; room: string; building: string; purpose: string; status: string; requestedBy?: string; email?: string };
type Queued = { ref: string; room: string; date: string; start: string; end: string; people: number; purpose: string; requestedBy: string };
type Event = { date: string; start: string; end: string; name: string; location?: string };

/** An end time one hour after start ("14:00" -> "15:00"), capped at 23:59; empty if start is unreadable. */
export function hourAfter(start: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(start.trim());
  if (!m) return "";
  const t = Math.min(Number(m[1]) * 60 + Number(m[2]) + 60, 23 * 60 + 59);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** A room question without an end time or a group size is answered for one hour and any size, and says so (QA RT-07). */
function withRoomDefaults(args: Args): { args: Args; assumed: string[] } {
  const a = { ...args }, assumed: string[] = [];
  if (!str(a.end_time) && hourAfter(str(a.start_time))) {
    a.end_time = hourAfter(str(a.start_time));
    assumed.push(`no end time was given, so one hour (${str(a.start_time)} to ${a.end_time}) was used`);
  }
  if (a.room === undefined && !(Number(a.people) >= 1)) { a.people = 1; assumed.push("no group size was given, so rooms of any size were included"); }
  if (a.room === undefined && !str(a.purpose)) a.purpose = "Room availability";
  return { args: a, assumed };
}

export async function finishedRead(actor: Actor, tool: ToolDef, given: Args): Promise<Record<string, unknown>> {
  const { args, assumed } = tool.id === "rooms.search" ? withRoomDefaults(given) : { args: given, assumed: [] as string[] };
  const said = assumed.length ? ` Tell the person: ${assumed.join("; ")}.` : "";
  // check_room_availability: one named room, by the booking engine's own rule
  if (tool.id === "rooms.search" && str(args.room)) return { answer: (await checkRoom(actor, args)) + said };
  if (tool.id === "rooms.list") {
    return { answer: listRoomsAnswer(await getRooms(actor.tenantId), { building: str(args.building), minCapacity: Number(args.min_capacity) || 0, room: str(args.room) }) };
  }

  const data = (await tool.run!(actor, args)) as Record<string, unknown>;
  switch (tool.id) {
    case "rooms.form":
      return { ...data, embed: roomFormEmbed((data.buildings as string[]) ?? [], (data.needs as string[]) ?? []), status: "displayed", form: "room request", step: 1, writes_performed: false };
    case "rooms.search": {
      const rooms = (data.rooms as Room[]) ?? [], note = String(data.note ?? "");
      const needs = Array.isArray(args.needs) ? (args.needs as unknown[]).filter((x): x is string => typeof x === "string") : [];
      return {
        embed: roomResultsEmbed(rooms, note, { purpose: str(args.purpose) || "Room request", date: str(args.date), start_time: str(args.start_time), end_time: str(args.end_time), people: Number(args.people) || 1, needs }),
        status: "displayed", step: 2, rooms_found: rooms.length, free_rooms_shown: rooms.map((r) => r.name), note,
        important: "Only the rooms in free_rooms_shown are known to be free. A room missing from it may be taken; use check_room_availability before saying anything about a specific room.",
        writes_performed: false, ...(assumed.length ? { assumed: `Say in one short sentence: ${assumed.join("; ")}.` } : {}),
      };
    }
    case "bookings.list": {
      const items = (data.items as Booking[]) ?? [];
      if (!items.length) return { answer: str(args.ref) ? `No booking ${str(args.ref)} among the bookings this person may see.` : "No bookings matched." };
      return {
        answer: items.slice(0, 40).map((i) => `- ${i.ref}: ${i.date} ${i.start} to ${i.end}: ${i.room} (${i.building}), ${i.purpose}, ${SHOWN_STATUS[i.status] ?? i.status}, requested by ${i.requestedBy || "unknown"} (${i.email || "no email"})`).join("\n"),
      };
    }
    case "approvals.queue": {
      const items = (data.items as Queued[]) ?? [];
      if (!items.length) return { answer: "Nothing is waiting for a decision." };
      return { answer: items.map((i) => `- ${i.ref}: ${i.room} on ${i.date} ${i.start} to ${i.end}, ${i.people} people, ${i.purpose} (requested by ${i.requestedBy})`).join("\n") + "\nTo decide, open the Bookings page." };
    }
    case "events.search": {
      const items = (data.items as Event[]) ?? [];
      const from = String(data.from ?? str(args.from_date)), to = String(data.to ?? str(args.to_date));
      const span = DAY.test(from) && DAY.test(to) ? `${weekdayOf(from)} ${from} to ${weekdayOf(to)} ${to}` : `${from} to ${to}`;
      if (!items.length) return { answer: `No events found in Digi for ${span}. Say so plainly; do not invent any. Student Life (events) or Athletics (games) can confirm.` };
      const rows = items.map((i) => `- ${DAY.test(i.date) ? `${weekdayOf(i.date)} ` : ""}${i.date} ${i.start} to ${i.end}: ${i.name}${i.location ? ` (${i.location})` : ""}`).join("\n");
      const all = items.length === 1 ? "1 found" : `${items.length} found; list all ${items.length}, one row each, leaving none out`;
      return { answer: `Events ${span} (only ones that have not ended yet). ${all}:\n${rows}${data.more ? "\nThere are more; ask the person to narrow the dates or name." : ""}` };
    }
    default:
      return data;
  }
}

async function checkRoom(actor: Actor, args: Args): Promise<string> {
  const room = str(args.room), date = str(args.date), start = str(args.start_time), end = str(args.end_time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(start) || !/^\d{1,2}:\d{2}$/.test(end)) return "Give the date as YYYY-MM-DD and the times as 24-hour HH:MM.";
  const hits = findRooms(await getRooms(actor.tenantId), room);
  if (!hits.length) return `I could not find a room called ${room}. Do not guess; ask the person to check the room name, or use list_rooms.`;
  if (hits.length > 1) return `More than one room matches ${room}: ${roomNames(hits)}. Ask the person which one they mean.`;
  const hit = hits[0], q = { date, start, end };
  const state = await roomState(actor.tenantId, hit.id, q);
  // when it is taken, offer free rooms like it in the same building, as Open WebUI does
  const nearby = state === "busy" ? ((await searchAvailable(actor.tenantId, { ...q, people: hit.capacity, building: hit.building })).rooms as Room[]) : [];
  return roomCheckAnswer(hit, q, state, nearby);
}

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
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const SHOWN_STATUS: Record<string, string> = { Tentative: "Waiting" };

type Booking = { ref: string; date: string; start: string; end: string; room: string; building: string; purpose: string; status: string; requestedBy?: string; email?: string };
type Queued = { ref: string; room: string; date: string; start: string; end: string; people: number; purpose: string; requestedBy: string };
type Event = { date: string; start: string; end: string; name: string; location?: string };

export async function finishedRead(actor: Actor, tool: ToolDef, args: Args): Promise<Record<string, unknown>> {
  // check_room_availability: one named room, by the booking engine's own rule
  if (tool.id === "rooms.search" && str(args.room)) return { answer: await checkRoom(actor, args) };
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
        writes_performed: false,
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
      const span = `${data.from ?? str(args.from_date)} to ${data.to ?? str(args.to_date)}`;
      if (!items.length) return { answer: `No events found in Digi for ${span}. Say so plainly; do not invent any. Student Life (events) or Athletics (games) can confirm.` };
      const rows = items.map((i) => `- ${i.date} ${i.start} to ${i.end}: ${i.name}${i.location ? ` (${i.location})` : ""}`).join("\n");
      return { answer: `Events ${span}:\n${rows}${data.more ? "\nThere are more; ask the person to narrow the dates or name." : ""}` };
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

import type { Room } from "../rooms";

/**
 * Looking up rooms the way people name them, and the answers Digi reads back. A port of the Open WebUI module digi_rooms.py (list_rooms,
 * check_room_availability) so the Strands runtime answers the same questions the same way; keep the two in step.
 */
export const SHOWN = 40; // the most rooms list_rooms writes into the conversation

/** A name's comparable forms: its letters and digits run together, and its initials ("DGCC D" and "Dugan-Gorges Conference Center D" both give
 *  "dgccd"); words with digits and one-letter words are kept whole. */
export function nameKeys(text: string): Set<string> {
  const words = text.toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+/g) ?? [];
  if (!words.length) return new Set();
  const initials = words.map((w) => (w.length === 1 || /\d/.test(w) ? w : w[0])).join("");
  return new Set(words.length > 1 ? [words.join(""), initials] : [words.join("")]);
}

const bySize = (a: Room, b: Room) => a.capacity - b.capacity || a.name.localeCompare(b.name);

/** Rooms whose listing matches a name as people say it: ignoring case and punctuation, a leading "the", the building in front, a code in brackets
 *  ("Performance Hall" for "Performance Hall (D-PER)") and initials. One exact match beats looser ones. */
export function findRooms(rooms: Room[], said: string): Room[] {
  const plain = said.replace(/^\s*the\s+/i, "");
  const want = nameKeys(plain);
  const joined = (plain.toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+/g) ?? []).join("");
  if (!want.size) return [];
  const exact: Room[] = [], loose: Room[] = [];
  for (const r of [...rooms].sort(bySize)) {
    const have = new Set([...nameKeys(r.name), ...nameKeys(r.name.replace(/\s*\([^)]*\)/g, "")), ...nameKeys(`${r.building} ${r.name}`)]);
    if ([...want].some((k) => have.has(k))) exact.push(r);
    else if (joined.length >= 3 && [...have].some((h) => h.includes(joined))) loose.push(r);
  }
  return exact.length ? exact : loose;
}

export const roomNames = (rooms: Room[]) => rooms.slice(0, 6).map((r) => `${r.name} (${r.building})`).join(", ");
const line = (r: Room) => `- ${r.name} (${r.building}): holds ${r.capacity}, ${r.features}`;

/** list_rooms: one room by name, or the rooms in a building or over a size, as Open WebUI's list_rooms answers it. */
export function listRoomsAnswer(all: Room[], q: { building?: string; minCapacity?: number; room?: string }): string {
  const room = (q.room ?? "").trim();
  if (room) {
    const hits = findRooms(all, room);
    if (!hits.length) return `No bookable room called ${room} was found. Ask the person to check the name, or list the rooms in its building.`;
    const head = hits.length > 1 ? `${room} matches more than one room; ask which one is meant:` : "Room found:";
    return [head, ...hits.slice(0, SHOWN).map(line)].join("\n");
  }
  const b = (q.building ?? "").trim().toLowerCase(), min = Number(q.minCapacity) || 0;
  let items = all.filter((r) => (!b || r.building.toLowerCase() === b) && r.capacity >= min).sort(bySize);
  if (!items.length) return "No rooms matched.";
  const largest = items[items.length - 1];
  let head = `${items.length} rooms matched, holding ${items[0].capacity} to ${largest.capacity} (largest: ${largest.name}, ${largest.building}).`;
  if (items.length > SHOWN) {
    // the biggest are kept, since "largest" and "over N" questions are the ones a short list gets wrong
    items = items.slice(-SHOWN);
    head += ` Only the ${SHOWN} largest are shown below, so this is a partial list: never say a room is absent because it is not below; look it up with room, or narrow by building or min_capacity.`;
  }
  return [head, ...items.map(line)].join("\n");
}

/** check_room_availability, once the room is known: Open WebUI's wording, from the booking engine's own answer for that one room. */
export function roomCheckAnswer(r: Room, q: { date: string; start: string; end: string }, state: "free" | "busy" | "past", freeNearby: Room[] = []): string {
  const when = `on ${q.date} from ${q.start} to ${q.end}`;
  if (state === "past") return `${q.date} ${q.start}-${q.end} has already passed, so ${r.name} cannot be booked then. Ask for a future date or time.`;
  if (state === "free") {
    return `${r.name} (${r.building}, holds ${r.capacity}) is FREE ${when}. Nothing is held yet: it is only held once a request is made, and every request still needs staff approval.`;
  }
  const others = freeNearby.filter((x) => x.building === r.building && x.id !== r.id).slice(0, 3).map((x) => x.name).join(", ");
  return `${r.name} is NOT free ${when}: an event or another request already holds it. Do not say it is free.${others ? ` Free rooms like it in ${r.building}: ${others}.` : ""}`;
}

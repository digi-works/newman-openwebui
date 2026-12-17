/**
 * The built-in tools as the Strands runtime offers them to the model: the same names, descriptions and arguments as the Open WebUI tool modules
 * (deployment/aws/owui-tools/*.py), so Digi behaves the same on both runtimes. `gateway` is the tool the call goes to (and that the person must be
 * allowed); check_room_availability is the room search narrowed to one named room. A test compares this list with the Open WebUI modules.
 * Connected (MCP) tools are offered to Strands directly, one tool each, so list_connected_tools and call_connected_tool are not needed there.
 */
export type StrandsTool = { name: string; gateway: string; description: string; input: Record<string, unknown> };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", additionalProperties: false, properties, required });
const str = (description: string) => ({ type: "string", description });
const int = (description: string, minimum = 0) => ({ type: "integer", minimum, description });
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });
const DATE = "Date as YYYY-MM-DD.", START = "Start time as 24-hour HH:MM.", END = "End time as 24-hour HH:MM.";

export const STRANDS_TOOLS: StrandsTool[] = [
  {
    name: "show_room_request_form", gateway: "rooms.form",
    description: "Show the room request form (step 1 of 2). Use this as soon as the person wants to book, reserve or request a room or space. Do not ask for the details in text.",
    input: obj({}),
  },
  {
    name: "find_available_rooms", gateway: "rooms.search",
    description: "Find rooms that are free for a request (step 2 of 2). Call this right after the room request form is submitted, or straight away when someone asks which rooms are free at a time.",
    input: obj({
      purpose: str("What the booking is for, or \"Room availability\" if they are only asking."), date: str(DATE), start_time: str(START),
      end_time: str("End time as 24-hour HH:MM, or empty for one hour from the start."), people: int("Number of people, or 1 if they did not say.", 1),
      building: str("Preferred building, or empty for no preference."), needs: list("Needs such as Display, Projector, Moveable seating, Whiteboard, Accessible entry."),
    }, ["purpose", "date", "start_time"]),
  },
  {
    name: "check_room_availability", gateway: "rooms.search",
    description: "Check whether ONE specific room is free at a date and time, using the same rules as booking (events and waiting or approved requests both make a room busy). Use it whenever someone asks if a named room is free or available, and before saying any specific room is free or taken. Never answer that from memory, from list_rooms, or from earlier messages.",
    input: obj({ room: str("The room's name, e.g. D254."), date: str(DATE), start_time: str(START), end_time: str("End time as 24-hour HH:MM. If the person gave no end time, leave it empty: one hour from the start is checked.") }, ["room", "date", "start_time"]),
  },
  {
    name: "list_rooms", gateway: "rooms.list",
    description: "List bookable rooms on campus with building, capacity and features, or look up one room by name. Use for questions like \"what rooms are in the Library\", \"rooms that hold 30 people\", \"the largest rooms\" or \"what is the capacity of St. John's Chapel\". For a question about one named room, pass room and leave the rest empty. Never say a room does not exist or is not listed unless this tool, called with room, says it found no such room. Read only. It does not say whether a room is free: use check_room_availability for that.",
    input: obj({ building: str("Building name to filter by, or empty for all."), min_capacity: int("Smallest capacity wanted, or 0 for any."), room: str("One room's name to look up (e.g. \"Performance Hall\", \"E118\"), or empty to list.") }),
  },
  {
    name: "list_bookings", gateway: "bookings.list",
    description: "List room bookings. People who may not see every booking get only their own. Use for \"what is booked on 2026-10-14\", \"which requests are still waiting\", \"my bookings\" or \"who requested BK-WTEVG\" (each line names the requester). Read only. When the person names a booking reference (BK-...), pass it as ref: it is found on any date, past ones too.",
    input: obj({ ref: str("Booking reference such as BK-WTEVG, or empty."), date: str("Date as YYYY-MM-DD, or empty for upcoming ones plus requests still waiting."), status: str("One of Waiting, Confirmed, Declined, Cancelled, Expired, or empty for all.") }),
  },
  {
    name: "request_room", gateway: "bookings.request",
    description: "Prepare a room request when the person picks a room. This does NOT submit it: Digi shows the person a confirmation card and the request is only sent when they press Confirm there. Never tell the person it is submitted; tell them to check the card and press Confirm. The card only exists once this is called: never mention a card without calling it, and call it again if they cannot see the card.",
    input: obj({
      room: str("Exact room name chosen."), purpose: str("What the booking is for."), date: str(DATE), start_time: str(START), end_time: str(END),
      people: int("Number of people.", 1), needs: list("Needs, if any."),
    }, ["room", "purpose", "date", "start_time", "end_time", "people"]),
  },
  {
    name: "cancel_booking", gateway: "bookings.cancel",
    description: "Prepare the cancellation of one of the person's own bookings by its reference (for example BK-7K2QX). This does NOT cancel it: Digi shows a confirmation card and it is only cancelled when the person presses Confirm. Never say it is cancelled.",
    input: obj({ ref: str("The booking reference, for example BK-7K2QX.") }, ["ref"]),
  },
  {
    name: "override_conflict", gateway: "bookings.override_conflict",
    description: "Ask to take a room that is held by someone else's WAITING request, when this one should take priority. This always needs another person's approval first, so it is only sent for approval; it does not take the room. Never say it is done. Tell the person it is waiting for approval.",
    input: obj({
      room: str("Exact room name."), purpose: str("What the booking is for."), date: str(DATE), start_time: str(START), end_time: str(END),
      people: int("Number of people.", 1), reason: str("Why this request should take priority."),
    }, ["room", "purpose", "date", "start_time", "end_time", "people", "reason"]),
  },
  {
    name: "approval_queue", gateway: "approvals.queue",
    description: "List room requests that are waiting for a decision. Read only. You cannot approve or decline anything: tell the person to open the Bookings page to decide.",
    input: obj({}),
  },
  {
    name: "search_events", gateway: "events.search",
    description: "Look up events on campus: what is happening this week, on a date, or an event by name (games, talks, concerts, campus life). Use it for any question about campus events or what is on, and answer only from what it returns; never invent an event. Read only.",
    input: obj({
      from_date: str("First date as YYYY-MM-DD, or empty for today."), to_date: str("Last date as YYYY-MM-DD, or empty for a week from from_date. At most 31 days."),
      query: str("Words in the event name, e.g. \"Jets\" or \"basketball\", or empty for everything."), include_classes: { type: "boolean", description: "True only when the person asks about classes or courses." },
    }),
  },
  {
    name: "send_calendar_invite", gateway: "events.invite",
    description: "Prepare a calendar invite when the person asks to schedule an event or meeting and invite people to it. The attendees get a real calendar invite (Yes / Maybe / No) by email, and the person who asked is invited too. Use only email addresses the person gave you in this conversation; never guess or make one up, and ask if any are missing. This does NOT send it: Digi shows a confirmation card and the invite is only sent when the person presses Confirm. Never say it is sent. This does not reserve a room; if they also need one, help them request one first and put that room in location.",
    input: obj({
      title: str("What the event is called."), date: str(DATE), start_time: str(START), end_time: str(END),
      attendees: str("Comma-separated email addresses of the people to invite."), location: str("Where it is (room and building, or an online link), or empty."), description: str("A short note for the invite, or empty."),
    }, ["title", "date", "start_time", "end_time", "attendees"]),
  },
  {
    name: "remember_this", gateway: "memory.remember",
    description: "Remember a short note for the person, ONLY when they clearly ask you to remember something (\"remember that...\", \"keep in mind...\"). Never use it on your own initiative. This does NOT save it: Digi shows a confirmation card and the note is only kept when the person presses Confirm. Never say it is saved.",
    input: obj({ text: str("The note, in the person's own words, as short as possible.") }, ["text"]),
  },
];

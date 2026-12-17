import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";

for (const k of ["MS_TENANT_ID", "MS_CLIENT_ID", "MS_CLIENT_SECRET", "MAIL_FROM"]) delete process.env[k];
const { STRANDS_TOOLS } = await import("@/lib/tools/strands-tools");
const { getTool } = await import("@/lib/tools/registry");
const { DIGI_SYSTEM } = await import("@/lib/runtime/digi-system");
const { findRooms, listRoomsAnswer, nameKeys, roomCheckAnswer, SHOWN } = await import("@/lib/tools/room-lookup");

const deployment = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, deployment), "utf8");
// Connected tools reach Strands one tool each, so the two Open WebUI wrappers around them have no Strands counterpart.
const OWUI_ONLY = new Set(["list_connected_tools", "call_connected_tool"]);

/** Each public tool method in the Open WebUI modules, with the gateway tools its body calls. */
function owuiTools(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const f of readdirSync(new URL("aws/owui-tools/", deployment)).filter((n) => n.endsWith(".py"))) {
    let current = "";
    for (const line of read(`aws/owui-tools/${f}`).split("\n")) {
      const def = /^ {4}def ([a-z][a-z_]*)\(/.exec(line);
      if (def) { current = def[1]; out.set(current, new Set()); continue; }
      if (/^ {4}def _/.test(line)) { current = ""; continue; }
      for (const m of line.matchAll(/(?:_call\("|tools\/)([a-z]+\.[a-z_]+)/g)) if (current) out.get(current)!.add(m[1]);
      if (current && /self\._(find_room|rooms)\(/.test(line)) out.get(current)!.add("rooms.list");
    }
  }
  return out;
}

describe("Strands offers the same tools as Open WebUI", () => {
  const owui = owuiTools();

  test("every Open WebUI tool has a Strands tool of the same name, and Strands has none of its own", () => {
    const want = [...owui.keys()].filter((n) => !OWUI_ONLY.has(n)).sort();
    assert.deepEqual(STRANDS_TOOLS.map((t) => t.name).sort(), want);
  });

  test("each Strands tool goes to a gateway tool its Open WebUI twin also uses, and that tool is registered", () => {
    for (const t of STRANDS_TOOLS) {
      assert.ok(getTool(t.gateway), `${t.name}: ${t.gateway} is not registered`);
      assert.ok(owui.get(t.name)!.has(t.gateway), `${t.name} calls ${[...owui.get(t.name)!]} on Open WebUI, not ${t.gateway}`);
    }
  });

  test("descriptions fit what the Strands service passes on (900 characters)", () => {
    for (const t of STRANDS_TOOLS) assert.ok(t.description.length <= 900, t.name);
  });

  test("Digi's instructions are word for word the Open WebUI ones", () => {
    const m = /SYSTEM = """([\s\S]*?)"""/.exec(read("aws/scripts/create-digi.py").replace(/\r\n/g, "\n"));
    assert.ok(m);
    assert.equal(DIGI_SYSTEM.replace(/\r\n/g, "\n"), m[1]);
  });
});

const room = (name: string, building: string, capacity: number, id = name) => ({ id, name, building, capacity, features: "Projector", tags: [] });
const ROOMS = [
  room("Performance Hall (D-PER)", "De Mattias Hall", 200), room("Dugan-Gorges Conference Center D", "Dugan Library", 40),
  room("St. John's Chapel", "Chapel", 120), room("D254", "De Mattias Hall", 30), room("D255", "De Mattias Hall", 30), room("E118", "Eck Hall", 25),
];

describe("finding a room the way people name it (as digi_rooms.py)", () => {
  test("name keys: letters run together, and initials", () => {
    assert.deepEqual([...nameKeys("Dugan-Gorges Conference Center D")].sort(), ["dgccd", "dugangorgesconferencecenterd"]);
    assert.deepEqual([...nameKeys("St. John's Chapel")].sort(), ["sjc", "stjohnschapel"]);
  });

  test("brackets, initials, a leading 'the', apostrophes and the building in front all match", () => {
    assert.deepEqual(findRooms(ROOMS, "Performance Hall").map((r) => r.name), ["Performance Hall (D-PER)"]);
    assert.deepEqual(findRooms(ROOMS, "DGCC D").map((r) => r.name), ["Dugan-Gorges Conference Center D"]);
    assert.deepEqual(findRooms(ROOMS, "the St Johns Chapel").map((r) => r.name), ["St. John's Chapel"]);
    assert.deepEqual(findRooms(ROOMS, "Eck Hall E118").map((r) => r.name), ["E118"]);
    assert.deepEqual(findRooms(ROOMS, "d254").map((r) => r.name), ["D254"]);
  });

  test("a part of a name is a looser match, used only when nothing matches exactly", () => {
    assert.deepEqual(findRooms(ROOMS, "D25").map((r) => r.name), ["D254", "D255"]);
    assert.deepEqual(findRooms(ROOMS, "Gym"), []);
  });
});

describe("the answers Strands reads back (as digi_rooms.py)", () => {
  test("list_rooms by name, by building, and an unknown room", () => {
    assert.equal(listRoomsAnswer(ROOMS, { room: "St John's Chapel" }), "Room found:\n- St. John's Chapel (Chapel): holds 120, Projector");
    assert.match(listRoomsAnswer(ROOMS, { room: "D25" }), /^D25 matches more than one room; ask which one is meant:/);
    assert.match(listRoomsAnswer(ROOMS, { room: "Gym" }), /^No bookable room called Gym was found\./);
    assert.match(listRoomsAnswer(ROOMS, { building: "de mattias hall" }), /^3 rooms matched, holding 30 to 200 \(largest: Performance Hall \(D-PER\), De Mattias Hall\)\./);
    assert.equal(listRoomsAnswer(ROOMS, { minCapacity: 500 }), "No rooms matched.");
  });

  test("a long list keeps the largest rooms and says it is partial", () => {
    const many = Array.from({ length: 70 }, (_, i) => room(`R${i + 1}`, "B", i + 1));
    const text = listRoomsAnswer(many, {});
    assert.match(text, /^70 rooms matched, holding 1 to 70 \(largest: R70, B\)\. Only the 40 largest are shown/);
    assert.equal(text.split("\n").length, SHOWN + 1);
    assert.ok(text.includes("- R70 (B)") && !text.includes("- R30 (B)"));
  });

  test("check_room_availability: free, taken (with free rooms like it), and past", () => {
    const d254 = ROOMS[3], q = { date: "2030-01-10", start: "14:00", end: "15:00" };
    assert.match(roomCheckAnswer(d254, q, "free"), /^D254 \(De Mattias Hall, holds 30\) is FREE on 2030-01-10 from 14:00 to 15:00\./);
    assert.equal(roomCheckAnswer(d254, q, "busy", [ROOMS[4], ROOMS[5]]),
      "D254 is NOT free on 2030-01-10 from 14:00 to 15:00: an event or another request already holds it. Do not say it is free. Free rooms like it in De Mattias Hall: D255.");
    assert.match(roomCheckAnswer(d254, q, "past"), /has already passed, so D254 cannot be booked then/);
  });
});

describe("room questions without an end time or a size (QA RT-07)", () => {
  test("one hour after the start, capped at the end of the day", async () => {
    const { hourAfter } = await import("@/lib/tools/finished-answers");
    assert.equal(hourAfter("14:00"), "15:00");
    assert.equal(hourAfter("9:30"), "10:30");
    assert.equal(hourAfter("23:30"), "23:59");
    assert.equal(hourAfter("2pm"), "");
  });

  test("Strands no longer has to ask for an end time or a size", () => {
    const find = STRANDS_TOOLS.find((t) => t.name === "find_available_rooms")!, check = STRANDS_TOOLS.find((t) => t.name === "check_room_availability")!;
    assert.deepEqual((find.input as { required: string[] }).required, ["purpose", "date", "start_time"]);
    assert.deepEqual((check.input as { required: string[] }).required, ["room", "date", "start_time"]);
    assert.doesNotMatch(JSON.stringify(STRANDS_TOOLS), /ask for it first/);
    assert.doesNotMatch(DIGI_SYSTEM, /ask for the end time/);
    assert.match(DIGI_SYSTEM, /which rooms are free at a time.*call find_available_rooms right away/);
  });

  test("the search runs for one hour and any size, and the model is told what was assumed", async () => {
    const { finishedRead } = await import("@/lib/tools/finished-answers");
    let seen: Record<string, unknown> = {};
    const tool = { id: "rooms.search", description: "", risk: "read" as const, permission: "bookings.create" as never, owuiToolId: "digi_rooms",
      run: async (_a: unknown, args: Record<string, unknown>) => { seen = args; return { rooms: [], note: "" }; } };
    const out = await finishedRead({ id: "u1", tenantId: "t1", permissions: [] } as never, tool, { date: "2030-01-10", start_time: "14:00" });
    assert.equal(seen.end_time, "15:00");
    assert.equal(seen.people, 1);
    assert.equal(seen.purpose, "Room availability");
    assert.match(String(out.assumed), /one hour \(14:00 to 15:00\).*any size/);
  });
});

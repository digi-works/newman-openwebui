import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { pageList, classCounts, filterClasses, filterInstructors, filterRooms, gaps, guessed, instructorCounts, overLoad } = await import("@/lib/term-data");

const cls = (id: string, extra = {}) => ({
  id, title: "Financial Accounting", credits: 3, enrolled: 21, seats: 25, seatsGuessed: false, mode: "IN_PERSON", subterm: "0",
  days: "TR", start: "09:25", end: "10:40", needsTime: true, room: "DEMAT-D242", roomType: "lecture", roomTypeGuessed: false,
  instructor: "Patrick Nance", labOf: null, labOfGuessed: false, offered: true, ...extra,
});
const fac = (name: string, extra = {}) => ({
  id: name.toLowerCase(), name, employment: "adjunct", employmentGuessed: false, maxLoad: 6, maxLoadGuessed: false, credits: 3, sections: 1,
  noTime: 0, unavailable: 0, preferred: 0, availability: "none" as const, ...extra,
});

describe("Term data: what is missing and what is guessed", () => {
  test("a class needs an instructor, a time when it meets at one, and a room when it meets in person at a time", () => {
    assert.deepEqual(gaps(cls("a")), []);
    assert.deepEqual(gaps(cls("a", { instructor: null })), ["instructor"]);
    assert.deepEqual(gaps(cls("a", { days: null, start: null, end: null, room: null })), ["time"]);
    assert.deepEqual(gaps(cls("a", { room: null })), ["room"]);
    assert.deepEqual(gaps(cls("a", { days: null, needsTime: false, room: null, roomType: null })), [], "online or arranged: nothing missing");
    assert.deepEqual(gaps(cls("a", { instructor: null, offered: false })), [], "no longer offered: nothing to fill in");
    assert.ok(guessed(cls("a", { seatsGuessed: true })) && !guessed(cls("a")));
  });

  test("filters and their counts agree; sections no longer offered only show on their own", () => {
    const rows = [cls("2026FA-ACCT2113-B"), cls("2026FA-BIOL1013-A", { instructor: null, seatsGuessed: true }), cls("2026FA-THTR3003-B", { offered: false })];
    assert.deepEqual(classCounts(rows), { all: 2, gaps: 1, guessed: 1, dropped: 1 });
    assert.deepEqual(filterClasses(rows, "all", "").map((c) => c.id), ["2026FA-ACCT2113-B", "2026FA-BIOL1013-A"]);
    assert.deepEqual(filterClasses(rows, "gaps", "").map((c) => c.id), ["2026FA-BIOL1013-A"]);
    assert.deepEqual(filterClasses(rows, "dropped", "").map((c) => c.id), ["2026FA-THTR3003-B"]);
    assert.deepEqual(filterClasses(rows, "all", "biol 1013").map((c) => c.id), ["2026FA-BIOL1013-A"], "plain section names are searchable");
  });

  test("rooms and instructors", () => {
    const rooms = [{ id: "DEMAT-D242", building: "DEMAT", capacity: 25, capacityGuessed: true, type: "lecture", typeGuessed: true, sections: 14, hours: 20, biggestClass: 21 },
      { id: "ECK-EH128", building: "ECK", capacity: 40, capacityGuessed: false, type: "lecture", typeGuessed: false, sections: 3, hours: 6, biggestClass: 30 }];
    assert.deepEqual(filterRooms(rooms, "guessed", "").map((r) => r.id), ["DEMAT-D242"]);
    assert.deepEqual(filterRooms(rooms, "all", "eck").map((r) => r.id), ["ECK-EH128"]);
    const people = [fac("Ann", { credits: 9 }), fac("Bob", { availability: "mock" }), fac("Cy", { noTime: 1 })];
    assert.ok(overLoad(people[0]) && !overLoad(people[1]));
    assert.deepEqual(instructorCounts(people), { all: 3, over: 1, guessed: 1, "no-time": 1 });
    assert.deepEqual(filterInstructors(people, "over", "").map((i) => i.name), ["Ann"]);
  });

  test("pages to click through: first, last and the ones next to the open page", () => {
    assert.deepEqual(pageList(0, 3), [0, 1, 2]);
    assert.deepEqual(pageList(0, 57), [0, 1, 2, 3, 4, null, 56]);
    assert.deepEqual(pageList(20, 57), [0, null, 19, 20, 21, null, 56]);
    assert.deepEqual(pageList(56, 57), [0, null, 52, 53, 54, 55, 56]);
  });
});

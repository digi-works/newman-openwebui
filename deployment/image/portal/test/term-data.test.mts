import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { pageList, classCounts, filterClasses, filterInstructors, filterRooms, gaps, guessed, instructorCounts, loadStatus, loadText, overLoad } = await import("@/lib/term-data");

const cls = (id: string, extra = {}) => ({
  id, title: "Financial Accounting", credits: 3, enrolled: 21, seats: 25, seatsGuessed: false, mode: "IN_PERSON", subterm: "0",
  firstDate: "2026-08-23", lastDate: "2026-12-12", days: "TR", start: "09:25", end: "10:40", needsTime: true, room: "DEMAT-D242", roomType: "lecture", roomTypeGuessed: false,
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
    assert.deepEqual(instructorCounts(people), { all: 3, full: 0, room: 2, over: 1, guessed: 1, "no-time": 1 });
    const full = fac("Di", { credits: 6 });
    assert.equal(loadStatus(full), "full");
    assert.deepEqual([people[0], people[1], full].map(loadText), ["Over by 3 cr", "3 cr free", "Full load"]);
    assert.deepEqual(filterInstructors([...people, full], "room", "").map((i) => i.name), ["Bob", "Cy"]);
    assert.deepEqual(filterInstructors(people, "over", "").map((i) => i.name), ["Ann"]);
  });

  test("pages to click through: first, last and the ones next to the open page", () => {
    assert.deepEqual(pageList(0, 3), [0, 1, 2]);
    assert.deepEqual(pageList(0, 57), [0, 1, 2, 3, 4, null, 56]);
    assert.deepEqual(pageList(20, 57), [0, null, 19, 20, 21, null, 56]);
    assert.deepEqual(pageList(56, 57), [0, null, 52, 53, 54, 55, 56]);
  });
});

describe("term data: where each column comes from", async () => {
  const { CLASS_FIELDS, INSTRUCTOR_FIELDS, bySource, sourceCounts } = await import("@/lib/term-data");
  const cls = (o: Record<string, unknown>) => ({
    id: "2026FA-X1-A", title: "X", credits: 3, enrolled: 10, seats: 10, seatsGuessed: true, mode: "IN_PERSON", subterm: null, days: "MWF", start: "09:00",
    end: "09:50", needsTime: true, room: "R1", roomType: "lecture", roomTypeGuessed: false, instructor: "A", labOf: null, labOfGuessed: false, offered: true, ...o,
  });
  const rows = [cls({}), cls({ id: "2026FA-X2-A", instructor: null }), cls({ id: "2026FA-X3-A", room: null }), cls({ id: "2026FA-X4-A", mode: "ONLINE_ASYNC", days: null, needsTime: false, room: null, roomType: null })];

  test("each column counts real, estimated, mock and missing separately", () => {
    const c = Object.fromEntries(sourceCounts(rows as never[], CLASS_FIELDS).map((x) => [x.field.key, x.counts]));
    assert.deepEqual(c.instructor, { real: 3, missing: 1 });
    assert.deepEqual(c.room, { real: 2, missing: 1 });           // the online class needs no room, so it isn't counted
    assert.deepEqual(c.seats, { estimated: 4 });
    assert.deepEqual(c.time, { real: 3 });
    assert.deepEqual(c.labOf, {});
  });

  test("picking a column and a source lists exactly those rows", () => {
    assert.deepEqual(bySource(rows as never[], CLASS_FIELDS, { field: "instructor", source: "missing" }).map((r: { id: string }) => r.id), ["2026FA-X2-A"]);
    assert.equal(bySource(rows as never[], CLASS_FIELDS, null).length, 4);
  });

  test("instructor availability is real when given, mock when made up, missing otherwise", () => {
    const f = INSTRUCTOR_FIELDS.find((x) => x.key === "availability")!;
    assert.equal(f.source({ availability: "given" } as never), "real");
    assert.equal(f.source({ availability: "mock" } as never), "mock");
    assert.equal(f.source({ availability: "none" } as never), "missing");
  });
});

describe("term data: what kind of class", async () => {
  const { filterKind, kindOptions, ANY_KIND } = await import("@/lib/term-data");
  const c = (id: string, mode: string, roomType: string | null, firstDate: string | null) => ({ id, mode, roomType, firstDate } as never);
  const rows = [c("a", "IN_PERSON", "off_site", "2026-08-23"), c("b", "IN_PERSON", "lecture", "2026-10-18"), c("c", "ONLINE_ASYNC", null, "2026-08-26"), c("d", "ONLINE_LIVE", null, "2026-08-17")];
  const ids = (r: { id: string }[]) => r.map((x) => x.id);

  test("filters by how, where and which part of the term, together", () => {
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, how: "online" })), ["c", "d"]);
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, how: "campus" })), ["b"], "in person means on campus; off site is its own");
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, how: "off_site" })), ["a"]);
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, place: "off_site" })), ["a"]);
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, place: "none" })), ["c", "d"]);
    assert.deepEqual(ids(filterKind(rows, { ...ANY_KIND, part: "2026-08-17" })), ["a", "d"], "Aug 17 and Aug 23 are the same Monday-to-Sunday week");
    assert.deepEqual(ids(filterKind(rows, { how: "campus", place: "lecture", part: "2026-10-12" })), ["b"]);
  });

  test("offers only what occurs, with counts", () => {
    const o = kindOptions(rows);
    assert.deepEqual(o.how.map((x) => [x.value, x.n]), [["campus", 1], ["off_site", 1], ["online", 2]]);
    assert.equal(o.place.find((x) => x.value === "none")!.label, "No room needed");
    assert.deepEqual(o.part.map((x) => [x.label, x.n]), [["Aug 17 – Aug 23", 2], ["Aug 24 – Aug 30", 1], ["Oct 12 – Oct 18", 1]], "start weeks, earliest first");
  });
});

describe("term data: rooms by type", async () => {
  const { roomTypeOptions } = await import("@/lib/term-data");
  test("one chip per type in use, biggest first", () => {
    const r = (type: string) => ({ type } as never);
    assert.deepEqual(roomTypeOptions([r("lecture"), r("off_site"), r("lecture")]).map((x) => [x.label, x.n]), [["Lecture", 2], ["Off site", 1]]);
  });
});

describe("term data: class dates", async () => {
  const { runsText, startWeek } = await import("@/lib/term-data");
  test("a class's dates read as a short range, and its start week begins on Monday", () => {
    assert.equal(runsText({ firstDate: "2026-08-23", lastDate: "2026-10-17" }), "Aug 23 – Oct 17");
    assert.equal(runsText({ firstDate: null, lastDate: null }), null);
    assert.equal(startWeek({ firstDate: "2026-08-23" }), "2026-08-17", "Sunday Aug 23 belongs to the week of Monday Aug 17");
    assert.equal(startWeek({ firstDate: "2026-08-24" }), "2026-08-24");
  });
});

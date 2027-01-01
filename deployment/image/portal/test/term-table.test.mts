import assert from "node:assert/strict";
import { describe, test } from "node:test";

const t = await import("@/lib/term-table");
import type { TermClass } from "@/lib/course-scheduling";

const base: TermClass = {
  id: "2026FA-NSG4053-A", title: "Nursing Leadership", credits: 3, enrolled: 20, seats: 25, seatsGuessed: false, mode: "IN_PERSON", subterm: null,
  firstDate: "2026-08-24", lastDate: "2026-12-12", days: "MW", start: "09:00", end: "09:50", needsTime: true, room: "EH120", roomType: "lecture",
  roomTypeGuessed: false, instructor: "Smith, Ann", labOf: null, labOfGuessed: false, offered: true, institute: "HP", meetings: null,
};
const c = (o: Partial<TermClass>): TermClass => ({ ...base, ...o });
const rows = [
  base,
  c({ id: "2026FA-BIO1104-B", title: "General Biology", room: "SC101", instructor: null, days: "TR", start: "13:00", end: "14:15", institute: "AS" }),
  c({ id: "2026FA-HNRS1004-A", title: "Honors Seminar", instructor: "Lee, Bo", days: "M", start: "08:00", end: "08:50",
    meetings: [{ days: "M", start: "08:00", end: "08:50" }, { days: "T", start: "18:00", end: "21:00" }] }),
  c({ id: "2026FA-ART1000-A", title: "Drawing", offered: false, room: null, instructor: null }),
];

describe("Term data table", () => {
  test("the default view is course, number, section, day, start, end, room and instructor; title is hidden (NU-99, NU-105)", () => {
    assert.deepEqual(t.DEFAULT_VIEW.columns, ["course", "number", "section", "day", "start", "end", "room", "instructor"]);
    assert.ok(!t.DEFAULT_VIEW.columns.includes("title"));
    assert.deepEqual(t.courseParts("2026FA-NSG4053-A"), { course: "NSG", number: "4053", section: "A" });
  });

  test("When is split into Day, Start time and End time (NU-100)", () => {
    assert.deepEqual(t.COLUMN.day.lines(base), ["Mon Wed"]);
    assert.deepEqual(t.COLUMN.start.lines(base), ["9:00am"]);
    assert.deepEqual(t.COLUMN.end.lines(base), ["9:50am"]);
  });

  test("a class with different times on different days stays one row, a line a meeting (NU-101)", () => {
    const h = rows[2]!;
    assert.deepEqual(t.COLUMN.day.lines(h), ["Mon", "Tue"]);
    assert.deepEqual(t.COLUMN.start.lines(h), ["8:00am", "6:00pm"]);
    assert.deepEqual(t.tableRecords([h], ["course", "day", "start"])[1], ["HNRS", "Mon / Tue", "8:00am / 6:00pm"]);
  });

  test("offered classes only by default; Status brings back the dropped ones", () => {
    assert.equal(t.applyTable(rows, "", t.DEFAULT_FILTERS, null).length, 3);
    assert.equal(t.applyTable(rows, "", {}, null).length, 4);
  });

  test("comma-separated search finds any of the terms (NU-111)", () => {
    assert.deepEqual(t.applyTable(rows, "NSG 4053, SC101", {}, null).map((r) => r.id), ["2026FA-NSG4053-A", "2026FA-BIO1104-B"]);
    assert.deepEqual(t.applyTable(rows, "nsg4053", {}, null).map((r) => r.id), ["2026FA-NSG4053-A"]);
    assert.deepEqual(t.applyTable(rows, "lee", {}, null).map((r) => r.id), ["2026FA-HNRS1004-A"]);
    assert.deepEqual(t.searchTerms(" a , ,B  c,a"), ["a", "b c"]);
  });

  test("one filter menu over every column, with None for empty values (NU-109)", () => {
    const f = { ...t.DEFAULT_FILTERS, instructor: [t.EMPTY] };
    assert.deepEqual(t.applyTable(rows, "", f, null).map((r) => r.id), ["2026FA-BIO1104-B"]);
    assert.deepEqual(t.applyTable(rows, "", { institute: ["AS"] }, null).map((r) => r.id), ["2026FA-BIO1104-B"]);
    const rooms = t.filterOptions(rows, "room", "", t.DEFAULT_FILTERS);
    assert.deepEqual(rooms, [{ value: "EH120", n: 2 }, { value: "SC101", n: 1 }]);
  });

  test("any column sorts both ways (NU-108)", () => {
    const asc = t.applyTable(rows, "", t.DEFAULT_FILTERS, { key: "start", dir: 1 }).map((r) => r.id);
    assert.deepEqual(asc, ["2026FA-HNRS1004-A", "2026FA-NSG4053-A", "2026FA-BIO1104-B"]);
    const desc = t.applyTable(rows, "", t.DEFAULT_FILTERS, { key: "course", dir: -1 }).map((r) => r.id);
    assert.deepEqual(desc, ["2026FA-NSG4053-A", "2026FA-HNRS1004-A", "2026FA-BIO1104-B"]);
  });

  test("columns move by drag and drop (NU-108)", () => {
    assert.deepEqual(t.moveColumn(["a", "b", "c", "d"] as never, "a" as never, "c" as never), ["b", "c", "a", "d"]);
    assert.deepEqual(t.moveColumn(["a", "b", "c", "d"] as never, "d" as never, "b" as never), ["a", "d", "b", "c"]);
  });

  test("saved views and columns are read back safely (NU-110)", () => {
    assert.deepEqual(t.parseViews('[{"name":"Mine","columns":["room","nope","room","day"]},{"name":"","columns":["day"]},5]'), [{ name: "Mine", columns: ["room", "day"] }]);
    assert.deepEqual(t.parseViews("not json"), []);
    assert.equal(t.parseColumns("{bad"), null);
    assert.deepEqual(t.parseColumns('["title","x"]'), ["title"]);
    assert.deepEqual(t.BUILT_IN_VIEWS.map((v) => v.name), ["Default view", "Instructor view", "Room view"]);
  });

  test("CSV export keeps Excel from running formulas", () => {
    const csv = t.toCsvText([["Title"], ["=HYPERLINK(1)"], ["a, b"]]);
    assert.equal(csv, "\uFEFFTitle\r\n'=HYPERLINK(1)\r\n\"a, b\"\r\n");
  });
});

describe("Term data table sorting", () => {
  test("classes with nothing in the column stay last, whichever way it sorts", () => {
    const more = [...rows, c({ id: "2026FA-ONL1000-A", days: null, start: null, end: null, meetings: null })];
    for (const dir of [1, -1] as const) assert.equal(t.applyTable(more, "", t.DEFAULT_FILTERS, { key: "start", dir }).at(-1)!.id, "2026FA-ONL1000-A");
  });
});

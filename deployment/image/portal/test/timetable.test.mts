import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { hasClash, hours, layout, options, pick, subjectOf, time12 } = await import("@/lib/timetable");
const { strictTls } = await import("@/lib/course-scheduling");

type M = Parameters<typeof layout>[0][number];
const m = (id: string, days: string | null, start: string | null, end: string | null, extra: Partial<M> = {}): M => ({
  id, course: id.split("-")[1] ?? id, title: id, days, start, end, room: "R1", roomType: "lecture", instructor: "Pat", enrolled: 10, seats: 10,
  mode: "IN_PERSON", needsTime: !!days, half: null, together: null, reason: null, problems: [], ...extra,
});

describe("timetable week view", () => {
  test("a Tue/Thu class is one block on each day", () => {
    const b = layout([m("2026FA-ACCT2113-B", "TR", "09:25", "10:40")]);
    assert.deepEqual(b.map((x) => [x.day, x.start, x.end, x.lanes]), [["T", 565, 640, 1], ["R", 565, 640, 1]]);
  });

  test("overlapping classes sit side by side, later ones reuse a free lane", () => {
    const b = layout([m("A-X1-A", "M", "09:00", "10:00"), m("A-X2-A", "M", "09:30", "10:30"), m("A-X3-A", "M", "10:15", "11:00")]);
    const lane = Object.fromEntries(b.map((x) => [x.members[0].id, [x.lane, x.lanes]]));
    assert.deepEqual(lane, { "A-X1-A": [0, 2], "A-X2-A": [1, 2], "A-X3-A": [0, 2] });
  });

  test("sections taught together are one block", () => {
    const b = layout([m("2026FA-COMM3103-A", "T", "13:00", "14:15", { together: "TT-4" }), m("2026FA-COMM3113-A", "T", "13:00", "14:15", { together: "TT-4" })]);
    assert.equal(b.length, 1);
    assert.equal(b[0].members.length, 2);
  });

  test("classes with no set time are not on the grid", () => {
    assert.deepEqual(layout([m("2026FA-BIOL4953-A", null, null, null)]), []);
  });

  test("the grid shows at least 7 am to 10 pm, widened to fit (NU-120)", () => {
    assert.deepEqual(hours([]), [420, 1320]);
    assert.deepEqual(hours(layout([m("A-X-A", "R", "06:30", "13:00"), m("A-Y-A", "R", "17:30", "22:30")])), [360, 1380]);
  });

  test("a class that meets at different times on different days is placed at each day's own time (NU-123)", () => {
    const b = layout([m("2026FA-HNRS1004-A", "M", "08:00", "08:50", {
      meetings: [{ days: "M", start: "08:00", end: "08:50" }, { days: "T", start: "18:00", end: "21:00" }] })]);
    assert.deepEqual(b.map((x) => [x.day, x.start, x.end]), [["M", 480, 530], ["T", 1080, 1260]]);
  });

  test("choices by room, instructor, subject and student group", () => {
    const rows = [m("2026FA-ACCT2113-B", "TR", "09:25", "10:40"), m("2026FA-ACCT3033-A", "TR", "10:50", "12:05", { room: "R2", instructor: "Lee" })];
    assert.deepEqual(options(rows, "room", {}).map((o) => [o.value, o.count]), [["R1", 1], ["R2", 1]]);
    assert.deepEqual(options(rows, "subject", {}).map((o) => [o.value, o.count]), [["ACCT", 2]]);
    const groups = { g: { label: "Accounting BS", courses: ["ACCT3033"] } };
    assert.deepEqual(options(rows, "group", groups), [{ value: "g", label: "Accounting BS", count: 1, detail: null }]);
    // a room says its size, and that it is a guess until Newman sends real sizes
    const sized = rows.map((r) => ({ ...r, roomCap: 30, roomCapGuessed: r.room === "R1" }));
    assert.deepEqual(options(sized, "room", {}).map((o) => o.detail), ["30 seats (est.)", "30 seats"]);
    assert.deepEqual(pick(rows, "instructor", "Lee", {}).map((r) => r.id), ["2026FA-ACCT3033-A"]);
    assert.equal(subjectOf("THEO1033"), "THEO");
  });

  test("only real clashes get the red outline, not missing information or guesses", () => {
    assert.equal(hasClash(m("a", "M", "09:00", "10:00", { problems: [{ rule: "ROOM_DOUBLE_BOOKED", basis: "real" }] })), true);
    assert.equal(hasClash(m("a", "M", "09:00", "10:00", { problems: [{ rule: "MISSING_FACULTY", basis: "real" }] })), false);
    assert.equal(hasClash(m("a", "M", "09:00", "10:00", { problems: [{ rule: "GROUP_OVERLAP", basis: "estimated" }] })), false);
  });

  test("times read like a timetable", () => {
    assert.equal(time12("09:25"), "9:25am");
    assert.equal(time12("13:00"), "1:00pm");
    assert.equal(time12("12:00"), "12:00pm");
  });

  test("Neon's sslmode=require becomes verify-full: the same strict check, said outright", () => {
    assert.equal(strictTls("postgresql://u:p@h.neon.tech/db?sslmode=require&channel_binding=require"),
      "postgresql://u:p@h.neon.tech/db?sslmode=verify-full&channel_binding=require");
    assert.equal(strictTls("postgresql://u:p@localhost/db"), "postgresql://u:p@localhost/db");
    assert.equal(strictTls("not a url"), "not a url");
  });
});

describe("timetable, one week at a time (NU-119)", async () => {
  const { inWeek, termWeeks, weekOf } = await import("@/lib/timetable");
  const full = m("2026FA-ACCT2113-B", "TR", "09:25", "10:40", { firstDate: "2026-08-25", lastDate: "2026-12-10" });
  const second8 = m("2026FA-NSG3002-A", "MW", "09:00", "10:00", { firstDate: "2026-10-19", lastDate: "2026-12-09" });
  const wedStart = m("2026FA-BIO1104-A", "MWF", "08:00", "08:50", { firstDate: "2026-08-26", lastDate: "2026-12-11" });

  test("weeks run Monday to Sunday across the term", () => {
    const w = termWeeks([full, second8, wedStart]);
    assert.equal(w[0]!.label, "Week 1 · Aug 24 – Aug 30, 2026");
    assert.equal(w.at(-1)!.sunday, "2026-12-13");
    assert.equal(w.length, 16);
    assert.equal(weekOf(w, "2026-10-21")!.n, 9);
  });

  test("a class shows only in the weeks it runs, and only on the days it meets that week", () => {
    assert.deepEqual(inWeek([full, second8, wedStart], "2026-08-24").map((r) => [r.id, r.days]), [["2026FA-ACCT2113-B", "TR"], ["2026FA-BIO1104-A", "WF"]]);
    assert.deepEqual(inWeek([second8], "2026-10-19").map((r) => r.days), ["MW"]);
    assert.deepEqual(inWeek([second8], "2026-10-12"), []);
  });
});

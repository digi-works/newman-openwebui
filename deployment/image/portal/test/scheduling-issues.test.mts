import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { category, describe: say, group, sectionName, slotLabel } = await import("@/lib/scheduling-issues");

const f = (rule: string, severity: "hard" | "soft" | "note", basis: "real" | "estimated" = "real") =>
  ({ rule, severity, basis, sections: ["2026FA-MUS4083-A"], detail: "", fixes: [] });

describe("course scheduling issues page", () => {
  test("the checker's own words say instructor, never faculty (NU-103)", () => {
    assert.equal(say({ rule: "FACULTY_UNAVAILABLE", detail: "The section is at a time the faculty member cannot teach." }), "The section is at a time the instructor cannot teach.");
    assert.equal(say({ rule: "PREFERENCE_MISSED", detail: "Outside the faculty member's preferred times." }), "Outside the instructor's preferred times.");
    assert.equal(say({ rule: "UNKNOWN_FACULTY", detail: "Faculty X is inactive." }), "Instructor X is inactive.");
  });
  test("each finding lands in the right place", () => {
    assert.equal(category(f("ROOM_DOUBLE_BOOKED", "hard")), "clash");
    assert.equal(category(f("MISSING_FACULTY", "hard")), "missing");
    assert.equal(category(f("NOT_PLACED", "hard")), "missing");
    assert.equal(category(f("MISSING_SLOT", "hard")), "missing");   // a section the solver couldn't place
    assert.equal(category(f("GROUP_OVERLAP", "hard", "estimated")), "guessed");
    assert.equal(category(f("REQUIRED_IN_EVENING", "soft", "estimated")), "guessed");
    assert.equal(category(f("PREFERENCE_MISSED", "soft")), "wish");
    assert.equal(category(f("TAUGHT_TOGETHER", "note")), "practice");
  });

  test("a clash on guessed data is not shown as a real clash", () => {
    assert.equal(category(f("ROOM_TOO_SMALL", "hard", "estimated")), "guessed");
  });

  test("groups keep every category, in order, with counts", () => {
    const g = group([f("ROOM_DOUBLE_BOOKED", "hard"), f("FACULTY_DOUBLE_BOOKED", "hard"), f("FACULTY_DOUBLE_BOOKED", "hard"), f("TAUGHT_TOGETHER", "note")]);
    assert.deepEqual(g.map((x) => [x.value, x.count]), [["clash", 3], ["missing", 0], ["review", 0], ["guessed", 0], ["wish", 0], ["practice", 1]]);
    assert.deepEqual(g[0].rules.map((r) => [r.title, r.items.length]), [["Instructor in two places", 2], ["Room double-booked", 1]]);
  });

  test("each finding is one plain sentence, with no internal codes", () => {
    assert.equal(say({ rule: "FACULTY_DOUBLE_BOOKED", detail: "cheek-rachel teaches 2026FA-NSG3072-A (R-1400-1600) and 2026FA-NSG4053-A" }),
      "The same instructor teaches both at overlapping times.");
    assert.equal(say({ rule: "GROUP_OVERLAP", detail: "Nursing BSN: 3000-level required: every section of NSG3072 overlaps every section of NSG4053." }),
      "Nursing BSN: 3000-level required: every section of NSG 3072 overlaps every section of NSG 4053.");
    assert.equal(say({ rule: "REQUIRED_IN_EVENING", detail: "2026FA-CS2003-X is a required course in evening slot M-1800-2000." }),
      "CS 2003 X is a required course in evening slot M-1800-2000.");
  });

  test("section codes and times read like the registrar's", () => {
    assert.equal(sectionName("2026FA-MUS4083-A"), "MUS 4083 A");
    assert.equal(sectionName("2026FA-THEO4023-YA"), "THEO 4023 YA");
    assert.equal(sectionName("odd"), "odd");
    assert.equal(slotLabel("TR", "09:25", "10:40"), "Tue Thu 9:25 am to 10:40 am");
    assert.equal(slotLabel("M", "18:00", "20:00"), "Mon 6:00 pm to 8:00 pm");
    assert.equal(slotLabel("F", "12:00", "12:50"), "Fri 12:00 pm to 12:50 pm");
  });
});

describe("day names", async () => {
  const { dayNames, withDayNames } = await import("@/lib/timetable");
  test("day letters read as three-letter names", () => {
    assert.equal(dayNames("MWF"), "Mon Wed Fri");
    assert.equal(dayNames("R"), "Thu");
    assert.equal(dayNames("MTWRF"), "Mon–Fri");
    assert.equal(withDayNames("Move NSG 4053 A to T 1:00 PM-4:00 PM, same room."), "Move NSG 4053 A to Tue 1:00 PM-4:00 PM, same room.");
    assert.equal(withDayNames("Move DNAP 8045 A to M 12:30 PM-2:30 PM"), "Move DNAP 8045 A to Mon 12:30 PM-2:30 PM");
  });
});

describe("a class that meets at different times on different days", async () => {
  const { sourceMeetings } = await import("@/lib/timetable");
  test("each meeting gets its own line; one shared time stays one line", () => {
    assert.deepEqual(sourceMeetings("M; T", "08:00; 18:00", "08:50; 21:00", "M", "08:00", "08:50"),
      [{ days: "M", start: "08:00", end: "08:50" }, { days: "T", start: "18:00", end: "21:00" }]);
    assert.equal(sourceMeetings("MWF", "08:00", "08:50", "MWF", "08:00", "08:50"), null);
    assert.equal(sourceMeetings("M; W", "08:00; 08:00", "08:50; 08:50", "M", "08:00", "08:50"), null, "same time both days");
    assert.equal(sourceMeetings("M; T", "08:00; 18:00", "08:50; 21:00", "W", "09:00", "09:50"), null, "moved in a draft: the new time only");
  });
});

describe("classes with few or no students", async () => {
  const { lowEnrolment, fixesFor, category, group } = await import("@/lib/scheduling-issues");
  test("are listed for review, zero first, in their own group", () => {
    const f = lowEnrolment([{ id: "2026FA-ART1013-A", enrolled: 3 }, { id: "2026FA-MUS1001-B", enrolled: 0 }]);
    assert.deepEqual(f.map((x) => x.sections[0]), ["2026FA-MUS1001-B", "2026FA-ART1013-A"]);
    assert.match(f[0]!.detail, /No students are enrolled/);
    assert.match(f[1]!.detail, /Only 3 students are enrolled/);
    assert.equal(category(f[0]!), "review");
    assert.equal(group(f).find((g) => g.value === "review")!.count, 2);
  });
  test("a suggested fix never moves one; the rest stay", () => {
    const move = (id: string) => ({ text: `Move ${id}`, changes: [{ section_id: id, slot_id: "T-1300-1600", room_id: null, faculty_id: null }] });
    const f = { sections: ["A", "B"], fixes: [move("A"), move("B")] };
    const out = fixesFor(f, (id) => (id === "A" ? 2 : 30));
    assert.deepEqual(out.fixes.map((x) => x.text), ["Move B"]);
    assert.deepEqual(out.held, ["A"]);
    assert.deepEqual(fixesFor(f, () => 30).fixes.length, 2, "no small class: every fix stays");
  });
});

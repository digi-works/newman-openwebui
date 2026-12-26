import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { moveChanges, parseChanges } = await import("@/lib/scheduling-fix");

describe("moving a class by hand (screen 7)", () => {
  test("one class moves to the new time and room and keeps its instructor", () => {
    const o = { member_rows: [{ section_id: "2026FA-ACCT2113-B", room_id: "DEMAT-D242", faculty_id: "F1" }], campus_members: ["2026FA-ACCT2113-B"] };
    assert.deepEqual(moveChanges(o, "MW-1000", "DEMAT-D251"), [{ section_id: "2026FA-ACCT2113-B", slot_id: "MW-1000", room_id: "DEMAT-D251", faculty_id: "F1" }]);
  });

  test("sections taught together all move; a partner site keeps its own room", () => {
    const o = {
      member_rows: [{ section_id: "A", room_id: "R1", faculty_id: "F1" }, { section_id: "B", room_id: "SITE-1", faculty_id: "F1" }],
      campus_members: ["A"],
    };
    assert.deepEqual(moveChanges(o, "S2", "R9"), [
      { section_id: "A", slot_id: "S2", room_id: "R9", faculty_id: "F1" },
      { section_id: "B", slot_id: "S2", room_id: "SITE-1", faculty_id: "F1" },
    ]);
  });

  test("the move is something the fix route accepts", () => {
    const o = { member_rows: [{ section_id: "2026FA-ACCT2113-B", room_id: "DEMAT-D242", faculty_id: null }], campus_members: ["2026FA-ACCT2113-B"] };
    assert.ok(parseChanges(moveChanges(o, "MW-1000", "DEMAT-D251")));
  });
});

describe("publishing several fixes as one draft", async () => {
  const { combine, parseChanges } = await import("@/lib/scheduling-fix");
  const ch = (section_id: string) => ({ section_id, slot_id: "MWF-0900-0950", room_id: "R1", faculty_id: null });
  test("picked fixes become one set of changes with one reason", () => {
    const out = combine([{ text: "Move A to Mon 9:00.", changes: [ch("A")] }, { text: "Move B to Mon 9:00.", changes: [ch("B")] }]);
    assert.equal(out.clash, null);
    assert.deepEqual(out.changes.map((c) => c.section_id), ["A", "B"]);
    assert.equal(out.reason, "2 fixes: Move A to Mon 9:00; Move B to Mon 9:00");
  });
  test("two picks that move the same class are refused", () => {
    assert.equal(combine([{ text: "x", changes: [ch("A")] }, { text: "y", changes: [ch("A")] }]).clash, "A");
  });
  test("up to 30 changes can be sent at once", () => {
    assert.ok(parseChanges(Array.from({ length: 30 }, (_, i) => ch(`S${i}`))));
    assert.equal(parseChanges(Array.from({ length: 31 }, (_, i) => ch(`S${i}`))), null);
  });
});

describe("bigger classes keep their place", async () => {
  const { priorityClass } = await import("@/lib/scheduling-fix");
  const e = (id: string) => ({ A: 18, B: 20, C: 20 } as Record<string, number>)[id];
  const mv = (id: string) => ({ changes: [{ section_id: id, slot_id: null, room_id: null, faculty_id: null }] });
  test("the class with the most students is the priority, unless tied", () => {
    assert.equal(priorityClass(["A", "B"], e), "B");
    assert.equal(priorityClass(["B", "C"], e), null);
    assert.equal(priorityClass(["A"], e), null);
  });
});

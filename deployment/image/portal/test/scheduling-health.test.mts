import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { health } = await import("@/lib/scheduling-health");
const { healthKey } = await import("@/lib/scheduling-health");
const run = (clashes: number, a: Partial<Record<"clash" | "missing" | "students" | "wishes", number>> = {}) =>
  ({ clashes, affected: { clash: 0, missing: 0, students: 0, wishes: 0, ...a } });

describe("timetable health", () => {
  test("a perfect timetable scores 100 and is healthy", () => {
    const h = health(run(0), 563);
    assert.equal(h.score, 100);
    assert.equal(h.grade, "Healthy");
    assert.deepEqual(h.parts.map((p) => p.weight), [40, 25, 20, 15]);
  });

  test("Newman's Fall 2026 original against the fixed draft", () => {
    const original = health(run(8, { missing: 42, students: 51, wishes: 35 }), 563);
    const fixed = health(run(0, { missing: 41, students: 50, wishes: 34 }), 563);
    assert.equal(original.score, 64);
    assert.equal(original.grade, "Needs work");
    assert.equal(fixed.score, 96);
    assert.equal(fixed.grade, "Healthy");
  });

  test("ten or more clashes take the clash part to zero, never below", () => {
    assert.equal(health(run(14), 100).parts[0]!.score, 0);
    assert.equal(health(run(14), 100).score, 60);
    assert.equal(health(run(14, { missing: 50 }), 100).grade, "Poor");
  });

  test("each finding counts against one parameter", () => {
    assert.equal(healthKey({ rule: "ROOM_DOUBLE_BOOKED", severity: "hard", basis: "real" }), "clash");
    assert.equal(healthKey({ rule: "NOT_PLACED", severity: "hard", basis: "real" }), "missing");
    assert.equal(healthKey({ rule: "GROUP_OVERLAP", severity: "hard", basis: "estimated" }), "students");
    assert.equal(healthKey({ rule: "REQUIRED_IN_EVENING", severity: "soft", basis: "estimated" }), "wishes");
    assert.equal(healthKey({ rule: "TAUGHT_TOGETHER", severity: "note", basis: "real" }), null);
  });

  test("no classes counts as nothing affected", () => {
    assert.equal(health(run(0, { missing: 3 }), 0).parts[1]!.score, 100);
  });
});

import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { activity, whoDid } = await import("@/lib/scheduling-activity");

const row = (id: number, kind: string, at: string, by: string | null, settings: Record<string, unknown> = {}, extra = {}) =>
  ({ id, term: "2026FA", kind, createdAt: at, createdBy: by, approvedAt: null, approvedBy: null, settings, ...extra });

describe("course scheduling history", () => {
  const rows = [
    row(1, "actual-timetable", "2026-11-23T17:54:00Z", "real/load_real.py", { source_file: "2026FA_courses.xlsx" }),
    row(2, "cpsat-1", "2026-11-24T06:38:00Z", "aakashj@digiworks.ai", { from_run: 1 }),
    row(3, "edit", "2026-12-23T15:25:00Z", "admin@digi.localhost",
      { from_run: 2, reason: "Move 2026FA-NSG4053-A to T 1:00 PM-4:00 PM, same room.", changes: [{}, {}] }, { approvedAt: "2026-12-24T09:00:00Z", approvedBy: "dean@newman.edu" }),
  ];
  const a = activity(rows);

  test("newest first: approvals, edits, generated drafts, imports", () => {
    assert.deepEqual(a.map((x) => x.kind), ["approve", "edit", "generate", "import"]);
  });
  test("each says what happened, from what, and who", () => {
    assert.equal(a[3].title, "Imported Newman's original (Fall 2026)");
    assert.equal(a[3].detail, "From the file 2026FA_courses.xlsx");
    assert.equal(a[3].who, "Course scheduler team");
    assert.equal(a[2].title, "Generated Fixed draft 1 (Fall 2026)");
    assert.equal(a[2].detail, "Fixed by the scheduler, starting from Newman's original (Fall 2026)");
    assert.equal(a[1].title, "Made Edited draft 2 (Fall 2026) by hand");
    assert.equal(a[1].detail, "Move NSG 4053 A to Tue 1:00 PM-4:00 PM, same room. — from Fixed draft 1 (Fall 2026) · 2 changes");
    assert.equal(a[0].who, "dean@newman.edu");
  });
  test("the automatic solver and the import are named, people by their address", () => {
    assert.equal(whoDid("scheduler.solve"), "Course scheduler (automatic)");
    assert.equal(whoDid(null), "Course scheduler team");
    assert.equal(whoDid("a@b.c"), "a@b.c");
  });
});

describe("course scheduling history: planning the next term", () => {
  test("a rollover names both terms and the timetable it started from", () => {
    const a = activity([
      row(1, "actual-timetable", "2026-11-23T17:54:00Z", "real/load_real.py"),
      { ...row(2, "rollover", "2026-12-24T10:00:00Z", "aakashj@digiworks.ai", { from_term: "2026FA", rolled_from_run: 1 }), term: "2027FA" },
    ]);
    assert.equal(a[0].kind, "rollover");
    assert.equal(a[0].title, "Rolled Fall 2026 over into Fall 2027");
    assert.equal(a[0].detail, "Starting from Newman's original (Fall 2026); dates moved to the new term");
  });
});

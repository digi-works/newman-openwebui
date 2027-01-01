import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { groupRuns, madeBy, madeWhen, matchesRun } = await import("@/lib/scheduling-runs");
const { category } = await import("@/lib/scheduling-issues");

const run = (id: number, label: string, o: Partial<{ original: boolean; createdBy: string | null; createdAt: string; clashes: number }> = {}) => ({
  id, term: "2026FA", label, checked: true, findings: 0, original: false, createdAt: "2026-12-04T21:58:00Z", createdBy: "aakashj@digiworks.ai", clashes: 0,
  byCategory: { clash: 0, missing: 0, review: 0, guessed: 0, wish: 0, practice: 0 }, clashKinds: [],
  affected: { clash: 0, missing: 0, students: 0, wishes: 0 }, ...o,
});
const RUNS = [
  run(1, "Newman's original (Fall 2026)", { original: true, createdBy: "load_real", clashes: 8 }),
  run(2, "Fixed draft 1 (Fall 2026)", { createdAt: "2026-11-24T10:00:00Z" }),
  run(4, "Fixed draft 3 (Fall 2026)", { createdBy: "maria@newmanu.edu" }),
  run(3, "Fixed draft 2 (Fall 2026)", { createdAt: "2026-12-04T20:10:00Z" }),
];

describe("the timetable picker", () => {
  test("puts the original first, then the drafts newest first", () => {
    const g = groupRuns(RUNS);
    assert.deepEqual(g.originals.map((r) => r.id), [1]);
    assert.deepEqual(g.drafts.map((r) => r.id), [4, 3, 2]);
  });

  test("search matches the name, the person who made it, and the date", () => {
    assert.deepEqual(groupRuns(RUNS, "draft 2").drafts.map((r) => r.id), [3]);
    assert.deepEqual(groupRuns(RUNS, "MARIA").drafts.map((r) => r.id), [4]);
    assert.deepEqual(groupRuns(RUNS, "Nov 24").drafts.map((r) => r.id), [2]);
    assert.equal(groupRuns(RUNS, "original").drafts.length, 0);
    assert.equal(matchesRun(RUNS[0], "   "), true);
  });

  test("shows when in campus time and who by the name before the @", () => {
    assert.equal(madeWhen("2026-12-04T21:58:00Z"), "Dec 4, 3:58 PM");
    assert.equal(madeBy("aakashj@digiworks.ai"), "aakashj");
    assert.equal(madeBy("load_real"), "load_real");
    assert.equal(madeBy("scheduler.solve"), "Scheduler (automatic)");   // never the program name (NU-85)
    assert.equal(madeBy("real/load_real.py"), "Scheduler team");
    assert.equal(madeBy(null), null);
  });

  test("counts a real clash exactly as the Issues page does", () => {
    assert.equal(category({ rule: "ROOM_DOUBLE_BOOKED", severity: "hard", basis: "real" }), "clash");
    assert.equal(category({ rule: "ROOM_DOUBLE_BOOKED", severity: "hard", basis: "estimated" }), "guessed");
    assert.equal(category({ rule: "MISSING_ROOM", severity: "hard", basis: "real" }), "missing");
  });
});

describe("the latest draft", async () => {
  const { latestDrafts } = await import("@/lib/scheduling-runs");
  test("is the newest draft of each term, never an original", () => {
    const runs = [run(1, "orig", { original: true }), run(2, "d1"), run(7, "d3"), run(6, "d2"), { ...run(9, "spring original", { original: true }), term: "2027SP" }];
    assert.deepEqual([...latestDrafts(runs)], [7]);
    assert.deepEqual([...latestDrafts([run(1, "orig", { original: true })])], []);
  });
});

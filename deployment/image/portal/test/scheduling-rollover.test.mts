import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { defaultSource, defaultTarget, plannable, shiftText } = await import("@/lib/scheduling-rollover");
const { runLabels } = await import("@/lib/timetable-export");

const sem = (id: string, start: string, imported = false, drafts = 0) => ({ id, name: id, start, imported, drafts });
const run = (id: number, term: string, original: boolean) => ({ id, term, original } as never);

describe("plan next term: defaults", () => {
  const sems = [sem("2026FA", "2026-08-24", true, 6), sem("2027SP", "2027-01-19"), sem("2027FA", "2027-08-23"), sem("2026SP", "2026-01-20")];
  test("the term to plan is the next one after the term shown that has no timetable", () => {
    assert.deepEqual(plannable(sems).map((s) => s.id), ["2027SP", "2027FA"], "never a term before the first one with a timetable");
    assert.equal(defaultTarget(sems, "2026FA"), "2027SP");
    assert.equal(defaultTarget(sems, "2027FA"), "2027FA", "a term with no timetable picked on the Dashboard is planned itself");
  });
  test("start from the same season last year, its newest draft first", () => {
    const runs = [run(1, "2026FA", true), run(6, "2026FA", false), run(7, "2026FA", false), run(9, "2026SP", true)];
    assert.equal(defaultSource(runs, "2027FA"), 7);
    assert.equal(defaultSource(runs, "2027SP"), 9, "Spring 2026 for Spring 2027");
    assert.equal(defaultSource([run(1, "2026FA", true)], "2027SP"), 1, "no Spring a year earlier: the latest term before");
    assert.equal(defaultSource(runs, "2025FA"), null);
  });
  test("a rollover is named as the new term's starting point", () => {
    assert.equal(runLabels([{ id: 30, term: "2027FA", kind: "rollover" }]).get(30)!.label, "Original Rollover (Fall 2027)");
    assert.equal(shiftText(364), "52 weeks later, same weekdays");
  });
});

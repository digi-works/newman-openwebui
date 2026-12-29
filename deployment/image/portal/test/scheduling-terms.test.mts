import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { roleLabel, termRoles } = await import("@/lib/scheduling-terms");

const terms = [
  { id: "2026SP", start: "2026-01-20", end: "2026-05-15" },
  { id: "2026FA", start: "2026-08-24", end: "2026-12-12" },
  { id: "2027SP", start: "2027-01-19", end: "2027-05-14" },
  { id: "2027FA", start: "2027-08-23", end: "2027-12-11" },
  { id: "2027SU", start: null, end: null },
];

describe("current active and planning terms (NU-89)", () => {
  test("in term: the running term is active, the next one is planned", () => {
    assert.deepEqual(termRoles(terms, "2026-10-01"), { active: "2026FA", planning: "2027SP" });
  });
  test("in a break: the latest term that started is active", () => {
    assert.deepEqual(termRoles(terms, "2026-12-29"), { active: "2026FA", planning: "2027SP" });
  });
  test("first day of a term counts as that term", () => {
    assert.deepEqual(termRoles(terms, "2027-01-19"), { active: "2027SP", planning: "2027FA" });
  });
  test("before any term, nothing is active and the first term is planned", () => {
    assert.deepEqual(termRoles(terms, "2025-01-01"), { active: null, planning: "2026SP" });
  });
  test("the labels", () => {
    const r = termRoles(terms, "2026-12-29");
    assert.equal(roleLabel("2026FA", r), "[Current Active Term]");
    assert.equal(roleLabel("2027SP", r), "[Current Planning Term]");
    assert.equal(roleLabel("2027FA", r), null);
  });
});

const { defaultRun, defaultTerm } = await import("@/lib/scheduling-terms");

describe("which term and timetable a page opens on (NU-95, NU-118)", () => {
  const sems = [
    { id: "2026FA", start: "2026-08-24", end: "2026-12-12", imported: true },
    { id: "2027SP", start: "2027-01-19", end: "2027-05-14", imported: true },
    { id: "2027FA", start: "2027-08-23", end: "2027-12-11", imported: false },
  ];
  test("Term data opens on the planning term when it has a timetable", () => {
    assert.equal(defaultTerm(sems, "2026-12-29"), "2027SP");
  });
  test("else on the active term", () => {
    assert.equal(defaultTerm(sems.map((s) => (s.id === "2027SP" ? { ...s, imported: false } : s)), "2026-12-29"), "2026FA");
  });
  const runs = [
    { id: 1, term: "2026FA", original: true, approvedAt: null },
    { id: 5, term: "2026FA", original: false, approvedAt: "2026-12-01T10:00:00Z" },
    { id: 7, term: "2026FA", original: false, approvedAt: "2026-12-20T10:00:00Z" },
    { id: 9, term: "2026FA", original: false, approvedAt: null },
    { id: 20, term: "2027SP", original: true, approvedAt: null },
    { id: 21, term: "2027SP", original: false, approvedAt: null },
  ];
  test("the most recently approved draft, not the newest draft", () => {
    assert.equal(defaultRun(runs, "2026FA")!.id, 7);
  });
  test("no approved draft: the term's Original Rollover", () => {
    assert.equal(defaultRun(runs, "2027SP")!.id, 20);
  });
  test("a term with no timetable: nothing", () => {
    assert.equal(defaultRun(runs, "2027FA"), undefined);
  });
});

describe("the draft marked final on the Dashboard (NU-118)", () => {
  const runs = [
    { id: 1, term: "2026FA", original: true, approvedAt: null },
    { id: 6, term: "2026FA", original: false, approvedAt: null },
    { id: 7, term: "2026FA", original: false, approvedAt: null },
    { id: 20, term: "2027SP", original: true, approvedAt: null },
  ];
  test("opens on the draft marked final", () => {
    assert.equal(defaultRun(runs, "2026FA", 6)!.id, 6);
  });
  test("a mark from another term is ignored", () => {
    assert.equal(defaultRun(runs, "2027SP", 6)!.id, 20);
  });
});

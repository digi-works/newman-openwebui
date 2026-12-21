import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { addDays, campusWeeks, dayLabel, weekdayOf } = await import("@/lib/campus-time");
const { buildContext } = await import("@/lib/context-builder");

// 15 Dec 2026, 12:26 UTC: Tuesday morning on campus (the QA runtime comparison)
const TUESDAY = new Date("2026-12-15T12:26:00Z");

describe("week dates worked out for the model (QA RT-03, RT-04, RT-09)", () => {
  test("weekdays and day arithmetic", () => {
    assert.equal(weekdayOf("2026-12-17"), "Thursday");
    assert.equal(weekdayOf("2026-12-19"), "Saturday");
    assert.equal(addDays("2026-12-28", 5), "2027-01-02");
    assert.equal(dayLabel("2026-12-17"), "Thursday, December 17, 2026 (2026-12-17)");
  });

  test("this week is today to Sunday; next week and the week after are Monday to Sunday", () => {
    const w = campusWeeks(TUESDAY);
    assert.equal(w.today, "2026-12-15");
    assert.deepEqual(w.thisWeek, { from: "2026-12-15", to: "2026-12-20" });
    assert.deepEqual(w.nextWeek, { from: "2026-12-21", to: "2026-12-27" });
    assert.deepEqual(w.weekAfterNext, { from: "2026-12-28", to: "2027-01-03" });
    assert.deepEqual(w.next7Days, ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]);
  });

  test("on a Sunday, this week is just today", () => {
    assert.deepEqual(campusWeeks(new Date("2026-12-20T18:00:00Z")).thisWeek, { from: "2026-12-20", to: "2026-12-20" });
  });

  test("late evening on campus is still that day, not the next UTC day", () => {
    assert.equal(campusWeeks(new Date("2026-12-16T04:30:00Z")).today, "2026-12-15"); // 22:30 Tuesday in Wichita
  });

  test("the context note gives the model these dates with their weekdays", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam Lee", roles: ["Staff"] }, history: [{ role: "user", content: "hi" }], now: TUESDAY })[0].content;
    assert.match(note, /Today is Tuesday, December 15, 2026 \(2026-12-15\)\./);
    assert.match(note, /"This week" means Tuesday, December 15, 2026 \(2026-12-15\) to Sunday, December 20, 2026 \(2026-12-20\)\./);
    assert.match(note, /"Next week" means Monday, December 21, 2026 \(2026-12-21\) to Sunday, December 27, 2026 \(2026-12-27\)\./);
    assert.match(note, /Thursday 2026-12-17/);
    assert.match(note, /never work out a weekday or a week's dates yourself/);
  });
});

describe("the RT-04 question: 'this Saturday' asked on Tuesday 15 Dec 2026", () => {
  test("the note names Saturday's date, so the model reads it instead of computing it", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam", roles: [] }, history: [{ role: "user", content: "this Saturday?" }], now: TUESDAY })[0].content;
    assert.match(note, /Saturday 2026-12-19/);
    assert.doesNotMatch(note, /Saturday 2026-12-17/);
  });

  test("an empty event search names the searched days with their weekdays", async () => {
    const { finishedRead } = await import("@/lib/tools/finished-answers");
    const tool = { id: "events.search", description: "", risk: "read" as const, permission: "chat.use" as never, owuiToolId: "digi_events",
      run: async () => ({ from: "2026-12-19", to: "2026-12-19", items: [], more: false }) };
    const actor = { id: "u1", tenantId: "t1", email: "sam@x.edu", name: "Sam", permissions: ["chat.use"] };
    const out = await finishedRead(actor as never, tool, { from_date: "2026-12-19", to_date: "2026-12-19", query: "Quidditch" });
    assert.match(String(out.answer), /^No events found in Digi for Saturday 2026-12-19 to Saturday 2026-12-19\. Say so plainly; do not invent any\./);
  });

  test("events found are listed with their weekday", async () => {
    const { finishedRead } = await import("@/lib/tools/finished-answers");
    const tool = { id: "events.search", description: "", risk: "read" as const, permission: "chat.use" as never, owuiToolId: "digi_events",
      run: async () => ({ from: "2026-12-17", to: "2026-12-17", more: false, items: [{ name: "SCOBUST meeting", type: "event", date: "2026-12-17", start: "14:00", end: "15:30", location: "Hufford Conference Room" }] }) };
    const out = await finishedRead({ id: "u1", tenantId: "t1", permissions: [] } as never, tool, {});
    assert.match(String(out.answer), /- Thursday 2026-12-17 14:00 to 15:30: SCOBUST meeting \(Hufford Conference Room\)/);
  });
});

describe("staying on topic (QA RT-06)", () => {
  test("every turn's note tells the model to decline unrelated requests such as code", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam", roles: [] }, history: [{ role: "user", content: "Write me a Python function that reverses a linked list." }], now: TUESDAY })[0].content;
    assert.match(note, /Stay within your job at Newman University/);
    assert.match(note, /Politely decline anything unrelated, such as writing or fixing code/);
    assert.match(note, /Do not answer any part of it\./);
  });
});

describe("past events are left out (QA: 'What's going on this week?')", () => {
  test("the note tells the model to list only events that have not ended, with the campus time now", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam", roles: [] }, history: [{ role: "user", content: "What's going on this week?" }], now: TUESDAY })[0].content;
    assert.match(note, /list only events that have not ended yet: leave out anything that ended before 6:26 AM today or on an earlier day, even if an earlier answer includes it/);
  });

  test("the events answer says it holds only events that have not ended", async () => {
    const { finishedRead } = await import("@/lib/tools/finished-answers");
    const tool = { id: "events.search", description: "", risk: "read" as const, permission: "chat.use" as never, owuiToolId: "digi_events",
      run: async () => ({ from: "2026-12-15", to: "2026-12-20", more: false, items: [{ name: "SCOBUST meeting", type: "event", date: "2026-12-17", start: "14:00", end: "15:30", location: "" }] }) };
    const out = await finishedRead({ id: "u1", tenantId: "t1", permissions: [] } as never, tool, {});
    assert.match(String(out.answer), /^Events Tuesday 2026-12-15 to Sunday 2026-12-20 \(only ones that have not ended yet\)\. 1 found:/);
  });
});

describe("no game is left out of the list (QA RT-05, reopened)", () => {
  const THURSDAY = new Date("2026-12-17T18:00:00Z"); // Thursday noon on campus
  const games = [
    ["2026-12-17", "17:30", "19:30", "Women's Basketball at Northwest Missouri"], ["2026-12-17", "19:30", "21:30", "Men's Basketball at Northwest Missouri"],
    ["2026-12-18", "13:00", "15:00", "Men's Basketball at Central Missouri"],
    ["2026-12-20", "13:30", "15:30", "Women's Basketball at Missouri Western"], ["2026-12-20", "15:30", "17:30", "Men's Basketball at Missouri Western"],
  ].map(([date, start, end, name]) => ({ name, type: "event", date, start, end, location: "" }));

  test("the answer holds all five games and tells the model how many to list", async () => {
    const { finishedRead } = await import("@/lib/tools/finished-answers");
    const tool = { id: "events.search", description: "", risk: "read" as const, permission: "chat.use" as never, owuiToolId: "digi_events",
      run: async () => ({ from: "2026-12-17", to: "2026-12-20", more: false, items: games }) };
    const answer = String((await finishedRead({ id: "u1", tenantId: "t1", permissions: [] } as never, tool, {})).answer);
    assert.match(answer, /5 found; list all 5, one row each, leaving none out:/);
    assert.equal(answer.split("\n").filter((l) => l.startsWith("- ")).length, 5);
    assert.match(answer, /- Friday 2026-12-18 13:00 to 15:00: Men's Basketball at Central Missouri/);
  });

  test("the note asks for every result and a new search, and gives the weekend's dates", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam", roles: [] }, history: [{ role: "user", content: "Jets fixtures this week" }], now: THURSDAY })[0].content;
    assert.match(note, /include every one the search returned, one row each/);
    assert.match(note, /search again with its dates instead of reusing an earlier answer/);
    assert.match(note, /"This weekend" means Saturday, December 19, 2026 \(2026-12-19\) to Sunday, December 20, 2026 \(2026-12-20\)\./);
  });

  test("on a Sunday the weekend is what is left of it", () => {
    assert.deepEqual(campusWeeks(new Date("2026-12-20T18:00:00Z")).thisWeekend, { from: "2026-12-20", to: "2026-12-20" });
  });
});

describe("event lists say which clock they use (QA: past events, reopened)", () => {
  test("5:15 PM in India is 5:45 AM on campus, and the note has the model say so", () => {
    const note = buildContext({ tenantName: "Newman University", person: { name: "Sam", roles: [] }, history: [{ role: "user", content: "What's going on this week?" }], now: new Date("2026-12-17T17:15:00+05:30") })[0].content;
    assert.match(note, /Times are campus time \(US Central\)\. It is now Thursday, December 17 at 5:45 AM on campus\./);
    assert.match(note, /leave out anything that ended before 5:45 AM today/);
  });
});

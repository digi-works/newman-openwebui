import { describe, test } from "node:test";
import assert from "node:assert/strict";

describe("Scheduler chat sessions (NU-125, NU-126)", async () => {
  const { MAX_SESSIONS, parseSessions, sessionTitle, upsert } = await import("@/lib/scheduler-sessions");
  const s = (id: string, updatedAt: number, turn = 1, step = 1) => ({ id, turn, step, updatedAt });

  test("read back newest first; broken or tampered entries are dropped", () => {
    const raw = JSON.stringify([s("a", 1), s("b", 3), { id: "<x>", turn: 1, step: 1, updatedAt: 2 }, { id: "c", turn: 1, step: 99, updatedAt: 4 }, null]);
    assert.deepEqual(parseSessions(raw).map((x) => x.id), ["b", "a"]);
    assert.deepEqual(parseSessions("not json"), []);
    assert.deepEqual(parseSessions(null), []);
    assert.deepEqual(parseSessions('{"a":1}'), []);
  });

  test("saving a step updates that session and moves it to the top, keeping at most ten", () => {
    let list = [s("a", 1), s("b", 2)];
    list = upsert(list, s("a", 5, 3, 3));
    assert.deepEqual(list.map((x) => [x.id, x.turn]), [["a", 3], ["b", 1]]);
    for (let i = 0; i < 15; i++) list = upsert(list, s(`n${i}`, 10 + i));
    assert.equal(list.length, MAX_SESSIONS);
    assert.equal(list[0]!.id, "n14");
  });

  test("titled by the step it reached", () => {
    assert.equal(sessionTitle({ step: 2 }), "Scheduler chat · Build the draft");
  });
});

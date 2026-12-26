import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { confirmed, termFacts } = await import("@/lib/term-confidence");

const FALL_2026 = {
  sections: { offered: 563, dropped: 0, inPerson: 261, onlineLive: 15, online: 179, arranged: 108 },
  missing: { instructor: 37, time: 0, room: 5 },
  rooms: { used: 60, guessed: 60 },
  instructors: { teaching: 159, guessedLoad: 159, availabilityMock: 53, availabilityGiven: 0 },
  guessed: { seatCaps: 563, studentGroups: 74, labLinks: 16 },
};

describe("term data: real, estimated or missing", () => {
  test("each fact splits into real, estimated and missing that add up to its total", () => {
    for (const f of termFacts(FALL_2026)) assert.equal(f.real + f.guessed + f.missing, f.total, f.key);
  });

  test("Fall 2026: names, times and rooms are real; sizes, seat limits, loads and availability are not", () => {
    const by = Object.fromEntries(termFacts(FALL_2026).map((f) => [f.key, f]));
    assert.equal(by.instructor!.real, 526);
    assert.equal(by.room!.missing, 5);
    assert.equal(by.roomSize!.real, 0);
    assert.equal(by.availability!.guessed, 53);
    assert.equal(by.availability!.missing, 106);
    assert.equal(confirmed(termFacts(FALL_2026)), 42);
  });

  test("a term with everything given is fully confirmed", () => {
    const all = { ...FALL_2026, missing: { instructor: 0, time: 0, room: 0 }, rooms: { used: 60, guessed: 0 },
      instructors: { teaching: 159, guessedLoad: 0, availabilityMock: 0, availabilityGiven: 159 }, guessed: { seatCaps: 0, studentGroups: 0, labLinks: 0 } };
    assert.equal(confirmed(termFacts(all)), 100);
  });
});

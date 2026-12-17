import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { eventQuery } = await import("@/lib/campus-events");

describe("reading an event search (QA RT-05)", () => {
  test("questions about the Jets become an athletics search with no name words", () => {
    for (const q of ["Newman Jets athletics fixtures this week, home or away", "Jets", "Newman Jets", "upcoming home games for the Jets", "sports this weekend"]) {
      assert.deepEqual(eventQuery(q), { athletics: true, words: [] }, q);
    }
  });

  test("a sport named stays as a word, inside the athletics search", () => {
    assert.deepEqual(eventQuery("Jets basketball games"), { athletics: true, words: ["basketball"] });
  });

  test("other searches keep their name words, without filler", () => {
    assert.deepEqual(eventQuery("WCTDC"), { athletics: false, words: ["WCTDC"] });
    assert.deepEqual(eventQuery("Staff Assembly events on campus"), { athletics: false, words: ["Staff", "Assembly"] });
    assert.deepEqual(eventQuery(""), { athletics: false, words: [] });
  });
});

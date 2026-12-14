import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { parseChanges, problemText, triedText } = await import("@/lib/scheduling-fix");

const one = { section_id: "2026FA-BIOL1013-A", slot_id: "MWF-0800-0850", room_id: "DEMAT-D110", faculty_id: "F123" };

describe("applying a fix: what the page may send", () => {
  test("a fix as the checker gives it passes through unchanged", () => {
    assert.deepEqual(parseChanges([one]), [one]);
    assert.deepEqual(parseChanges([{ ...one, room_id: null, faculty_id: undefined }]), [{ ...one, room_id: null, faculty_id: null }]);
  });

  test("anything else is refused", () => {
    for (const bad of [null, {}, [], "x", [null], [{ slot_id: "x" }], [{ ...one, room_id: 5 }], [{ ...one, room_id: "a;b" }],
      [one, one], Array.from({ length: 11 }, (_, i) => ({ ...one, section_id: `S${i}` }))]) {
      assert.equal(parseChanges(bad), null, JSON.stringify(bad));
    }
  });
});

describe("applying a fix: what the page says", () => {
  const p = { rule: "ROOM_DOUBLE_BOOKED", sections: ["2026FA-BIOL1013-A", "2026FA-CHEM1114-B"] };
  test("problems in plain words", () => assert.equal(problemText(p), "Room double-booked (BIOL 1013 A, CHEM 1114 B)"));
  test("try results", () => {
    assert.equal(triedText({ ok: true, added: [], removed: [p] }), "Checked just now: it fixes 1 problem and adds none.");
    assert.match(triedText({ ok: true, added: [], removed: [] }), /no longer fixes/);
    assert.match(triedText({ ok: false, added: [p], removed: [] }), /^Not safe any more: it would add Room double-booked \(BIOL 1013 A/);
  });
});

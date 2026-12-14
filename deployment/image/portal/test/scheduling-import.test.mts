import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { changeText, hasChanges, previewHeadline, slotText, someSections } = await import("@/lib/scheduling-import");

const base = {
  term: "2026FA", sections: 560, timed: 276, rooms: 60, instructors: 159, loaded: true,
  added: [] as string[], removed: [] as string[], changed: [] as { section_id: string; what: string[]; before: (string | null)[]; after: (string | null)[] }[],
  same: 560, new_rooms: [] as string[], new_instructors: [] as string[],
};

describe("import preview, in plain words", () => {
  test("times and changes", () => {
    assert.equal(slotText("TR-0925-1040"), "TR 9:25am to 10:40am");
    assert.equal(slotText(null), "none");
    assert.equal(slotText("odd"), "odd");
    assert.equal(changeText({ section_id: "x", what: ["time", "room"], before: ["TR-0925-1040", "DEMAT-D242", "a"], after: ["TR-0700-0750", null, "a"] }),
      "time TR 9:25am to 10:40am → TR 7:00am to 7:50am; room DEMAT-D242 → none");
  });

  test("a new term, a newer file and the same file again", () => {
    assert.match(previewHeadline({ ...base, loaded: false }), /Nothing is loaded for Fall 2026 yet/);
    assert.ok(hasChanges({ ...base, loaded: false }));
    const newer = { ...base, removed: ["2026FA-THTR3003-B"], changed: [{ section_id: "2026FA-ACCT2113-B", what: ["time"], before: [], after: [] }], same: 558 };
    assert.equal(previewHeadline(newer), "Fall 2026: 560 sections (276 at a set time), 159 instructors, 60 rooms. Compared with the latest original: 1 changed, 1 no longer in the file, 558 the same.");
    assert.ok(hasChanges(newer));
    assert.match(previewHeadline(base), /nothing changed/);
    assert.equal(hasChanges(base), false);
  });

  test("long lists are cut short", () => {
    const ids = Array.from({ length: 10 }, (_, i) => `2026FA-BIOL10${10 + i}-A`);
    assert.equal(someSections(ids, 2), "BIOL 1010 A, BIOL 1011 A and 8 more");
  });
});

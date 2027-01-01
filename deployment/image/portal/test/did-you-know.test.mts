import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Did you know? per role (NU-91)", () => {
  test("the migration adds the setting to roles, on for every existing role", () => {
    assert.match(read("db/migrations/0022_did_you_know_per_role.sql"), /alter table roles add column show_did_you_know boolean not null default true/);
  });

  test("anyone holding a role with it off doesn't see the bar, and Admin can be switched too", () => {
    const session = read("src/lib/session.ts"), roles = read("src/lib/admin-roles.ts"), layout = read("src/app/(app)/layout.tsx");
    assert.match(session, /didYouKnow: rows\.every\(\(r\) => r\.show_did_you_know !== false\)/);
    assert.match(layout, /user\.didYouKnow \? <TopbarTicker/);
    // the Admin check for permissions comes after the Did you know change, so the bar can be turned off for Admin
    assert.ok(roles.indexOf("update roles set show_did_you_know") < roles.indexOf("The Admin role always has every permission"));
  });
});

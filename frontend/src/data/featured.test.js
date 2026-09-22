import { test } from "node:test";
import assert from "node:assert/strict";
import featured from "./featured.js";

test("featured objects are well formed", () => {
  const ids = new Set();
  for (const f of featured) {
    assert.ok(f.id && !ids.has(f.id), `unique id: ${f.id}`);
    ids.add(f.id);
    assert.ok(f.label && f.kind && f.blurb, f.id);
    assert.ok(f.query.name || Number.isInteger(f.query.naif_id), `${f.id} needs a name or naif_id`);
    assert.ok(f.band >= 1 && f.band <= 6, `${f.id} band`);
    assert.ok(["fixed", "follow"].includes(f.view), `${f.id} view`);
    if (f.focus) assert.ok(!Number.isNaN(Date.parse(f.focus)), `${f.id} focus date`);
  }
});

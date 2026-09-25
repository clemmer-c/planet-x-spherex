import { test } from "node:test";
import assert from "node:assert/strict";
import featuredSpots from "./featuredSpots.js";

test("featured spots are complete", () => {
  const ids = new Set();
  for (const f of featuredSpots) {
    assert.ok(!ids.has(f.id));
    ids.add(f.id);
    assert.ok(f.target.ra >= 0 && f.target.ra < 360 && Math.abs(f.target.dec) <= 90);
    assert.ok(f.band === "color" || (f.band >= 1 && f.band <= 6));
    assert.ok(["picture", "changes"].includes(f.view));
    assert.ok(f.blurb.length > 80);
  }
});

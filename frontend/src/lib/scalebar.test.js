import { test } from "node:test";
import assert from "node:assert/strict";
import { pixelsAcross, scaleBar } from "./scalebar.js";

test("scale bar picks a round length that fits", () => {
  assert.deepEqual(scaleBar(0.25), { arcmin: 5, fraction: 5 / 15, label: "5′" });
  assert.equal(scaleBar(0.5).arcmin, 10);
  assert.equal(scaleBar(1).arcmin, 20);
  for (const size of [0.25, 0.5, 1]) assert.ok(scaleBar(size).fraction <= 0.34);
});

test("pixel count across a cutout", () => {
  assert.equal(pixelsAcross(0.25), 146);
  assert.equal(pixelsAcross(1), 585);
});

test("zoomed-in views get a bar in arcseconds", () => {
  const bar = scaleBar(0.25 / 16);
  assert.equal(bar.label, "10″");
  assert.ok(bar.fraction > 0 && bar.fraction <= 0.34);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { collectMovers, describeShift, headingArrow, rateArrow, sampleIndexes } from "./motion.js";

test("12 pixels toward the northeast", () => {
  const d = (12 * 6.15) / 3600 / Math.SQRT2;
  const s = describeShift({ ra: 10, dec: 0 }, { ra: 10 + d, dec: d });
  assert.equal(s.compass, "ne");
  assert.ok(Math.abs(s.pixels - 12) < 0.01);
});

test("compass points and the RA wrap at 0/360", () => {
  const step = 10 / 3600;
  assert.equal(describeShift({ ra: 0, dec: 0 }, { ra: 0, dec: -step }).compass, "s");
  assert.equal(describeShift({ ra: 359.999, dec: 0 }, { ra: 0.001, dec: 0 }).compass, "e");
  assert.equal(describeShift({ ra: 0.001, dec: 0 }, { ra: 359.999, dec: 0 }).compass, "w");
});

test("missing positions give null", () => {
  assert.equal(describeShift(null, { ra: 1, dec: 1 }), null);
  assert.equal(describeShift({ ra: 1 }, { ra: 1, dec: 1 }), null);
});

test("rate arrow points the way the object moves on a north-up, east-left picture", () => {
  const east = rateArrow({ x: 0.5, y: 0.5, rate_ra_arcsec_per_hour: 30, rate_dec_arcsec_per_hour: 0 }, 0.25);
  assert.ok(east.x2 < 0.5 && Math.abs(east.y2 - 0.5) < 1e-9);
  const north = rateArrow({ x: 0.5, y: 0.5, rate_ra_arcsec_per_hour: 0, rate_dec_arcsec_per_hour: 3000 }, 0.25);
  assert.ok(north.y2 < 0.5);
  assert.ok(Math.abs(0.5 - north.y2 - 0.2) < 1e-9, "long arrows are capped");
  assert.equal(rateArrow({ x: 0.5, y: 0.5 }, 0.25), null);
});

test("heading arrow from two positions", () => {
  const a = headingArrow({ ra: 10, dec: 0 }, { ra: 10, dec: 0.01 });
  assert.equal(a.compass, "n");
  assert.ok(a.y2 < a.y1);
  assert.equal(headingArrow({ ra: 10, dec: 0 }, { ra: 10, dec: 0 }), null);
});

test("known objects are gathered into tracks, visible ones first", () => {
  const movers = collectMovers({
    0: [{ name: "(9) Metis", ra: 1, dec: 1, likely_visible: false }, { name: "(1) Ceres", ra: 2, dec: 2, likely_visible: true }],
    3: [{ name: "(9) Metis", ra: 1.1, dec: 1, likely_visible: false }],
  });
  assert.deepEqual(movers.map((m) => m.name), ["(1) Ceres", "(9) Metis"]);
  assert.deepEqual(movers[1].points.map((p) => p.index), [0, 3]);
  assert.deepEqual(sampleIndexes(3, 8), [0, 1, 2]);
  assert.deepEqual(sampleIndexes(100, 3), [0, 50, 99]);
});

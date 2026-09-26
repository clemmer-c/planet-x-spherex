import { test } from "node:test";
import assert from "node:assert/strict";
import { describeShift } from "./motion.js";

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

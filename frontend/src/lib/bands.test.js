import { test } from "node:test";
import assert from "node:assert/strict";
import { BAND_RANGES, bandRangeLabel, formatHoursSpan, formatMicrons, positionInBand } from "./bands.js";

test("band ranges match the SPHEREx documentation", () => {
  assert.deepEqual(BAND_RANGES[1], [0.75, 1.09]);
  assert.deepEqual(BAND_RANGES[6], [4.42, 5.0]);
  assert.equal(bandRangeLabel(3), "1.63–2.41 µm");
  assert.equal(bandRangeLabel(9), "");
});

test("microns are shown with useful precision", () => {
  assert.equal(formatMicrons(0.90831), "0.908 µm");
  assert.equal(formatMicrons(4.0284), "4.03 µm");
  assert.equal(formatMicrons(null), "?");
});

test("position in band is clamped to 0-1", () => {
  assert.equal(positionInBand(1, 0.75), 0);
  assert.equal(positionInBand(1, 1.09), 1);
  assert.ok(Math.abs(positionInBand(1, 0.92) - 0.5) < 0.01);
  assert.equal(positionInBand(1, 2), 1);
  assert.equal(positionInBand(1, null), null);
});

test("time spans read naturally", () => {
  assert.equal(formatHoursSpan(0.25), "15 minutes");
  assert.equal(formatHoursSpan(5), "5.0 hours");
  assert.equal(formatHoursSpan(171.09), "7.1 days");
  assert.equal(formatHoursSpan(null), null);
});

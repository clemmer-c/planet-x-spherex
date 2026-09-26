import { test } from "node:test";
import assert from "node:assert/strict";
import { exportIndices, exportScale, fileStem } from "./animation.js";

test("pictures are enlarged by a whole number to about 540 px", () => {
  assert.equal(exportScale(146), 4);
  assert.equal(exportScale(293), 2);
  assert.equal(exportScale(585), 1);
});

test("long sequences are thinned evenly, keeping both ends", () => {
  assert.deepEqual(exportIndices(5, 80), [0, 1, 2, 3, 4]);
  const idx = exportIndices(200, 80);
  assert.equal(idx.length, 80);
  assert.equal(idx[0], 0);
  assert.equal(idx.at(-1), 199);
});

test("file names", () => {
  assert.equal(fileStem("Barnard's Star", 3), "spherex-barnard-s-star-band3");
  assert.equal(fileStem("3I/ATLAS", "color"), "spherex-3i-atlas-colour");
  assert.equal(fileStem("", 1), "spherex-sky-band1");
});

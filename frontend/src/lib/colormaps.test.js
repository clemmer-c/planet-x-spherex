import { test } from "node:test";
import assert from "node:assert/strict";
import { applyColormap, colormapGradient, isColormap, lutFor } from "./colormaps.js";

test("inferno runs from black to pale yellow and gets brighter", () => {
  const lut = lutFor("inferno");
  assert.equal(lut.length, 768);
  assert.deepEqual([...lut.slice(0, 3)], [0, 0, 4]);
  const last = [...lut.slice(765, 768)];
  assert.ok(last[0] > 240 && last[1] > 240 && last[2] < 180);
  const lum = (i) => 0.2126 * lut[i * 3] + 0.7152 * lut[i * 3 + 1] + 0.0722 * lut[i * 3 + 2];
  for (let i = 8; i < 256; i += 8) assert.ok(lum(i) > lum(i - 8), `step ${i}`);
});

test("colouring keeps alpha and leaves grey alone", () => {
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 0, 128, 128, 128, 255]);
  applyColormap(px, "inferno");
  assert.deepEqual([...px.slice(0, 4)], [0, 0, 4, 255]);
  assert.equal(px[7], 0);
  const grey = new Uint8ClampedArray([10, 10, 10, 255]);
  applyColormap(grey, "grey");
  assert.deepEqual([...grey], [10, 10, 10, 255]);
  assert.ok(isColormap("inferno") && !isColormap("jet"));
  assert.match(colormapGradient("inferno"), /^linear-gradient/);
});

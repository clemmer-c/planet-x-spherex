import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME, MAX_ZOOM, centerOn, clampView, panBy, toPicture, zoomAt, zoomLabel } from "./viewport.js";

test("the picture always covers the viewer", () => {
  assert.deepEqual(clampView({ z: 0.5, x: 30, y: -5 }, 100, 100), HOME);
  assert.deepEqual(clampView({ z: 2, x: -150, y: 20 }, 100, 100), { z: 2, x: -100, y: 0 });
  assert.equal(clampView({ z: 99, x: 0, y: 0 }, 100, 100).z, MAX_ZOOM);
});

test("zooming keeps the point under the pointer still", () => {
  const v = zoomAt(HOME, 2, 25, 75, 100, 100);
  assert.equal(v.z, 2);
  const p = toPicture(v, 25, 75, 100, 100);
  assert.ok(Math.abs(p.x - 0.25) < 1e-9 && Math.abs(p.y - 0.75) < 1e-9);
  const back = zoomAt(v, 0.5, 25, 75, 100, 100);
  assert.deepEqual(back, HOME);
});

test("pan stays inside the picture, and points map to fractions", () => {
  const v = panBy({ z: 4, x: 0, y: 0 }, -1000, -50, 100, 100);
  assert.deepEqual(v, { z: 4, x: -300, y: -50 });
  assert.equal(toPicture(HOME, 50, 50, 100, 100).x, 0.5);
  assert.equal(toPicture(HOME, 150, 50, 100, 100), null);
  const c = centerOn({ z: 4, x: 0, y: 0 }, 0.5, 0.5, 100, 100);
  assert.deepEqual(c, { z: 4, x: -150, y: -150 });
  assert.equal(zoomLabel(2), "2×");
  assert.equal(zoomLabel(3.46), "3.5×");
  assert.equal(zoomLabel(12.4), "12×");
});

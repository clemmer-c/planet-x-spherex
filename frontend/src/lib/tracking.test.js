import { test } from "node:test";
import assert from "node:assert/strict";
import { angularDistance, closestFrameIndex, fixedSkyFrames, projectToImage, describeMotion, skyBox } from "./tracking.js";

const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol;

test("angular distance", () => {
  assert.ok(near(angularDistance(0, 0, 1, 0), 1));
  assert.ok(near(angularDistance(359.5, 0, 0.5, 0), 1)); // across RA 0
  assert.ok(near(angularDistance(10, 89, 190, 89), 2)); // across the pole
});

test("projection: north is up, east is left", () => {
  const c = projectToImage(150, 20, 150, 20, 0.25);
  assert.ok(near(c.x, 0.5) && near(c.y, 0.5));
  const north = projectToImage(150, 20.05, 150, 20, 0.25);
  assert.ok(near(north.x, 0.5, 1e-9) && north.y < 0.5);
  assert.ok(near(north.y, 0.5 - 0.05 / 0.25, 1e-4));
  const east = projectToImage(150.05, 20, 150, 20, 0.25);
  assert.ok(east.x < 0.5); // east (larger RA) appears on the left
  assert.equal(projectToImage(330, -20, 150, 20, 0.25), null); // opposite side of the sky
});

test("fixed-sky frames keep the object in the field", () => {
  const frames = [
    { object_ra: 10.2, object_dec: 0, offset_deg: 0.5, mjd_start: 3 },
    { object_ra: 10.0, object_dec: 0, offset_deg: 0.5, mjd_start: 1 },
    { object_ra: 10.05, object_dec: 0, offset_deg: 1.9, mjd_start: 2 }, // too near the detector edge
    { object_ra: 10.05, object_dec: 0, offset_deg: 0.9, mjd_start: 2.5 },
  ];
  const out = fixedSkyFrames(frames, { ra: 10, dec: 0 }, 0.25);
  assert.deepEqual(
    out.map((f) => f.mjd_start),
    [1, 2.5],
  );
});

test("closest frame to a date", () => {
  const frames = [
    { time_start: "2025-08-01T00:00:00Z" },
    { time_start: "2025-12-14T17:26:00Z" },
    { time_start: "2026-03-18T00:00:00Z" },
  ];
  assert.equal(closestFrameIndex(frames, "2025-12-15"), 1);
  assert.equal(closestFrameIndex(frames, undefined), 0);
});

test("motion description", () => {
  const m = describeMotion(
    { object_ra: 10, object_dec: 0, time_start: "2025-01-01T00:00:00Z" },
    { object_ra: 10, object_dec: 0.01, time_start: "2025-01-01T02:00:00Z" },
  );
  assert.ok(near(m.arcsec, 36, 1e-6));
  assert.ok(near(m.hours, 2));
  assert.equal(describeMotion(null, {}), null);
});

test("sky box marks the area a cutout covers", () => {
  const box = skyBox(100, 0, 0.25);
  assert.equal(box.length, 4);
  assert.ok(near(box[0][0], 99.875) && near(box[1][0], 100.125));
  assert.ok(near(box[0][1], -0.125) && near(box[2][1], 0.125));
  // Near the pole the same patch of sky spans far more right ascension.
  const high = skyBox(100, 60, 0.25);
  assert.ok(near(high[1][0] - high[0][0], 0.25 / Math.cos((60 * Math.PI) / 180), 1e-9));
  // And it never runs off either end of the right-ascension circle.
  assert.ok(skyBox(0.01, 0, 0.25).every(([ra]) => ra >= 0 && ra < 360));
});

test("unprojectFromImage undoes projectToImage", async () => {
  const { projectToImage, unprojectFromImage } = await import("./tracking.js");
  for (const [ra0, dec0] of [[10, 0], [359.95, 45], [180, -80]]) {
    for (const [x, y] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.7]]) {
      const { ra, dec } = unprojectFromImage(x, y, ra0, dec0, 0.5);
      const p = projectToImage(ra, dec, ra0, dec0, 0.5);
      assert.ok(Math.abs(p.x - x) < 1e-9 && Math.abs(p.y - y) < 1e-9, `${ra0},${dec0} ${x},${y}`);
    }
  }
});

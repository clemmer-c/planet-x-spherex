import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCoordinates, formatRaDec } from "./coords.js";

const close = (a, b) => Math.abs(a - b) < 1e-4;

test("decimal degrees", () => {
  assert.deepEqual(parseCoordinates("127.69 -39.17"), { ra: 127.69, dec: -39.17 });
  assert.deepEqual(parseCoordinates("  10, +20 "), { ra: 10, dec: 20 });
});

test("sexagesimal forms agree", () => {
  for (const text of ["08:30:46.7 -39:10:39", "08h30m46.7s -39d10m39s", "08 30 46.7 -39 10 39"]) {
    const c = parseCoordinates(text);
    assert.ok(c, text);
    assert.ok(close(c.ra, 127.694583), text);
    assert.ok(close(c.dec, -39.1775), text);
  }
});

test("negative zero declination keeps its sign", () => {
  const c = parseCoordinates("00:00:00 -00:30:00");
  assert.ok(close(c.dec, -0.5));
});

test("names and bad input return null", () => {
  for (const text of ["M42", "3I/ATLAS", "", "400 10", "10 95", "1 2 3", "08:61:00 10:00:00", null]) {
    assert.equal(parseCoordinates(text), null, String(text));
  }
});

test("format", () => {
  assert.equal(formatRaDec({ ra: 1.5, dec: -2 }, 1), "RA 1.5°, Dec -2.0°");
});

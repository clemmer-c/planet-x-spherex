// Plain-language motion between two positions on the sky, for screen readers and captions:
// "moved 12 pixels (74″) toward the northeast". Pure, tested in motion.test.js.

import { PIXEL_SCALE_ARCSEC } from "./scalebar.js";

// Eight compass points, starting at north and going through east (as on the sky: east is left
// in our north-up pictures, but "east" is still east).
export const COMPASS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

// Offset of b from a: east and north in arcseconds, on a flat patch of sky.
export function offsetArcsec(a, b) {
  const dec0 = ((a.dec + b.dec) / 2) * (Math.PI / 180);
  const dRa = ((((b.ra - a.ra) % 360) + 540) % 360) - 180;
  return { east: dRa * Math.cos(dec0) * 3600, north: (b.dec - a.dec) * 3600 };
}

// { arcsec, pixels, bearing (degrees east of north), compass (one of COMPASS) } or null.
export function describeShift(a, b) {
  if (!a || !b || ![a.ra, a.dec, b.ra, b.dec].every(Number.isFinite)) return null;
  const { east, north } = offsetArcsec(a, b);
  const arcsec = Math.hypot(east, north);
  const bearing = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
  return {
    arcsec,
    pixels: arcsec / PIXEL_SCALE_ARCSEC,
    bearing,
    compass: COMPASS[Math.round(bearing / 45) % 8],
  };
}

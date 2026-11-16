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

// ---- Motion arrows drawn on the picture (components/FrameAnnotations.jsx) ----
// Pictures are north up and east left, so on the picture east is -x and north is -y.

// An arrow showing where a known object is heading: from its position, the distance it covers in
// `hours` (SkyBoT's rate), kept between `min` and `max` of the picture width so slow and fast
// movers both read. Returns { x1, y1, x2, y2 } as fractions of the picture, or null.
export function rateArrow(obj, sizeDeg, { hours = 6, min = 0.05, max = 0.2 } = {}) {
  const east = obj?.rate_ra_arcsec_per_hour;
  const north = obj?.rate_dec_arcsec_per_hour;
  if (!Number.isFinite(east) || !Number.isFinite(north) || !Number.isFinite(obj.x) || !Number.isFinite(obj.y)) return null;
  const speed = Math.hypot(east, north);
  if (!speed || !sizeDeg) return null;
  const length = Math.min(max, Math.max(min, (speed * hours) / (sizeDeg * 3600)));
  return { x1: obj.x, y1: obj.y, x2: obj.x - (east / speed) * length, y2: obj.y - (north / speed) * length };
}

// The direction of travel between two sky positions as an arrow starting at (x, y) on the
// picture, `length` long. For the ringed object in the "follow" view, where every picture is
// centred on it and the stars stream past instead.
export function headingArrow(a, b, x = 0.5, y = 0.5, length = 0.16) {
  const shift = describeShift(a, b);
  if (!shift || shift.arcsec < 0.5) return null;
  const rad = (shift.bearing * Math.PI) / 180;
  // bearing is degrees east of north: east = sin, north = cos.
  return { x1: x, y1: y, x2: x - Math.sin(rad) * length, y2: y - Math.cos(rad) * length, compass: shift.compass };
}

// Known objects seen in several frames of a sequence, gathered into tracks:
// knownByIndex: { [frameIndex]: [objects] } -> [{ name, kind, link, likely_visible, rate, points: [{ index, ra, dec }] }]
// Brightest-looking (likely visible, then most sightings) first.
export function collectMovers(knownByIndex) {
  const byName = new Map();
  for (const [i, objects] of Object.entries(knownByIndex)) {
    for (const o of objects ?? []) {
      let m = byName.get(o.name);
      if (!m) {
        m = { name: o.name, kind: o.kind, link: o.link, likely_visible: false, vmag: o.vmag, rate: o.rate_arcsec_per_hour, points: [] };
        byName.set(o.name, m);
      }
      m.likely_visible ||= Boolean(o.likely_visible);
      if (o.vmag != null && (m.vmag == null || o.vmag < m.vmag)) m.vmag = o.vmag;
      m.points.push({ index: Number(i), ra: o.ra, dec: o.dec });
    }
  }
  const out = [...byName.values()];
  for (const m of out) m.points.sort((a, b) => a.index - b.index);
  return out.sort(
    (a, b) => Number(b.likely_visible) - Number(a.likely_visible) || b.points.length - a.points.length || (a.vmag ?? 99) - (b.vmag ?? 99),
  );
}

// Up to `count` frame indexes spread evenly through a sequence (always the first and last).
export function sampleIndexes(n, count) {
  if (n <= count) return [...Array(n).keys()];
  const step = (n - 1) / (count - 1);
  return [...new Set([...Array(count).keys()].map((k) => Math.round(k * step)))];
}

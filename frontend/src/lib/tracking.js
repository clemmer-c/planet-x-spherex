// Geometry helpers for following moving objects. Pure functions, tested in tracking.test.js.

const RAD = Math.PI / 180;

// Great-circle distance in degrees (haversine, stable for small angles).
export function angularDistance(ra1, dec1, ra2, dec2) {
  const d1 = dec1 * RAD;
  const d2 = dec2 * RAD;
  const h = Math.sin((d2 - d1) / 2) ** 2 + Math.cos(d1) * Math.cos(d2) * Math.sin(((ra2 - ra1) * RAD) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / RAD;
}

// Where (ra, dec) lands in a north-up, east-left cutout of width sizeDeg centered on (ra0, dec0).
// Returns fractions of the image width/height from the top-left corner (0.5, 0.5 = center),
// matching how the backend reprojects cutouts (gnomonic/TAN projection).
export function projectToImage(ra, dec, ra0, dec0, sizeDeg) {
  const r = ra * RAD;
  const d = dec * RAD;
  const r0 = ra0 * RAD;
  const d0 = dec0 * RAD;
  const cosc = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(r - r0);
  if (cosc <= 0) return null; // other side of the sky
  const xi = (Math.cos(d) * Math.sin(r - r0)) / cosc / RAD;
  const eta = ((Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(r - r0)) / cosc) / RAD;
  return { x: 0.5 - xi / sizeDeg, y: 0.5 - eta / sizeDeg };
}

// SPHEREx detectors are 3.5 degrees wide. If the object sits more than this far from the
// image center, a cutout around it is likely to run off the detector edge.
export const MAX_OFFSET_DEG = 1.65;

// Frames for the "fixed patch of sky" view: every frame in which the object stays well inside a
// cutout centered on `anchor` (its position in the frame the user picked). For fast movers this
// is a few hours; for Pluto it can be days. Sorted oldest first.
export function fixedSkyFrames(allFrames, anchor, sizeDeg, margin = 0.35) {
  return allFrames
    .filter(
      (f) =>
        f.object_ra != null &&
        angularDistance(f.object_ra, f.object_dec, anchor.ra, anchor.dec) < margin * sizeDeg &&
        (f.offset_deg == null || f.offset_deg < MAX_OFFSET_DEG),
    )
    .sort((a, b) => a.mjd_start - b.mjd_start);
}

// Index of the frame whose start time is closest to `isoDate` (or 0 if none given).
export function closestFrameIndex(frames, isoDate) {
  if (!isoDate || !frames.length) return 0;
  const t = Date.parse(isoDate);
  let best = 0;
  let bestDiff = Infinity;
  frames.forEach((f, i) => {
    const diff = Math.abs(Date.parse(f.time_start) - t);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  });
  return best;
}

// Plain-language description of how far the object moved between two frames.
export function describeMotion(a, b) {
  if (!a || !b || a.object_ra == null || b.object_ra == null) return null;
  const arcsec = angularDistance(a.object_ra, a.object_dec, b.object_ra, b.object_dec) * 3600;
  const hours = Math.abs(Date.parse(b.time_start) - Date.parse(a.time_start)) / 3.6e6;
  return { arcsec, hours, pixels: arcsec / 6.15 };
}

// The four corners of a square patch of sky, centered on (ra, dec) and sizeDeg across. Used to
// draw the area a cutout covers on the sky map, so you can see what the images below show.
// Lines of RA crowd together near the poles, hence the 1/cos(dec).
export function skyBox(ra, dec, sizeDeg) {
  const half = sizeDeg / 2;
  const cos = Math.max(Math.cos((dec * Math.PI) / 180), 1e-6);
  const dRa = half / cos;
  const north = Math.min(dec + half, 90);
  const south = Math.max(dec - half, -90);
  const wrap = (value) => ((value % 360) + 360) % 360;
  return [
    [wrap(ra - dRa), south],
    [wrap(ra + dRa), south],
    [wrap(ra + dRa), north],
    [wrap(ra - dRa), north],
  ];
}

// Inverse of projectToImage: fractions of a north-up cutout (0,0 = top-left) back to { ra, dec }.
// Used to turn a click on a picture into a sky position.
export function unprojectFromImage(x, y, ra0, dec0, sizeDeg) {
  const xi = (0.5 - x) * sizeDeg * RAD;
  const eta = (0.5 - y) * sizeDeg * RAD;
  const d0 = dec0 * RAD;
  const rho = Math.hypot(xi, eta);
  if (rho === 0) return { ra: ra0, dec: dec0 };
  const c = Math.atan(rho);
  const dec = Math.asin(Math.cos(c) * Math.sin(d0) + (eta * Math.sin(c) * Math.cos(d0)) / rho);
  const ra =
    ra0 * RAD + Math.atan2(xi * Math.sin(c), rho * Math.cos(d0) * Math.cos(c) - eta * Math.sin(d0) * Math.sin(c));
  return { ra: (((ra / RAD) % 360) + 360) % 360, dec: dec / RAD };
}

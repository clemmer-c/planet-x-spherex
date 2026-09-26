// Helpers for the spectrum chart (components/Spectrum.jsx). Pure, tested in spectrum.test.js.
//
// SPHEREx has no slit or grating: each detector sits behind a "linear variable filter" whose
// colour changes smoothly from one edge to the other. So a star seen near the top of a band-3
// image is measured at about 2.4 µm, and the same star seen near the bottom of another band-3
// image at about 1.6 µm. Over one six-month sky pass SPHEREx steps each patch of sky across all six
// filters, and every exposure gives one point of the star's spectrum: 102 wavelength channels in all.
//
// To build a spectrum we measure the target in images taken at many different filter positions.
// Measuring every image of a spot would take minutes, so we choose a spread of them first. The
// image outline IRSA lists (the footprint) tells us where on the detector the target falls, and
// that gives the wavelength to within a few percent without downloading anything (checked against
// the images' own wavelength maps for bands 1, 3 and 5, September 2026). The chart then uses the
// exact wavelength measured from each image.

// SPHEREx's six bands, micrometres (SPHEREx Explanatory Supplement).
export const BAND_RANGES = {
  1: [0.75, 1.09],
  2: [1.1, 1.62],
  3: [1.63, 2.41],
  4: [2.42, 3.82],
  5: [3.83, 4.41],
  6: [4.42, 5.0],
};

export const SPECTRUM_RANGE = [0.72, 5.03];

// Gnomonic projection around (ra0, dec0), degrees on the tangent plane (same as lib/tracking.js).
function project(ra, dec, ra0, dec0) {
  const r = Math.PI / 180;
  const a = ra * r;
  const d = dec * r;
  const a0 = ra0 * r;
  const d0 = dec0 * r;
  const cosc = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a - a0);
  const x = (Math.cos(d) * Math.sin(a - a0)) / cosc;
  const y = (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a - a0)) / cosc;
  return [x / r, y / r];
}

// Where point p sits inside the quadrilateral q (4 corners, in order): (u, v) in 0..1 along the
// first and second edges. Newton's method on the bilinear map.
export function quadPosition(p, q) {
  let u = 0.5;
  let v = 0.5;
  for (let k = 0; k < 25; k += 1) {
    const fx = (1 - u) * (1 - v) * q[0][0] + u * (1 - v) * q[1][0] + u * v * q[2][0] + (1 - u) * v * q[3][0] - p[0];
    const fy = (1 - u) * (1 - v) * q[0][1] + u * (1 - v) * q[1][1] + u * v * q[2][1] + (1 - u) * v * q[3][1] - p[1];
    const xu = -(1 - v) * q[0][0] + (1 - v) * q[1][0] + v * q[2][0] - v * q[3][0];
    const yu = -(1 - v) * q[0][1] + (1 - v) * q[1][1] + v * q[2][1] - v * q[3][1];
    const xv = -(1 - u) * q[0][0] - u * q[1][0] + u * q[2][0] + (1 - u) * q[3][0];
    const yv = -(1 - u) * q[0][1] - u * q[1][1] + u * q[2][1] + (1 - u) * q[3][1];
    const det = xu * yv - xv * yu;
    if (!det) return null;
    const du = (fx * yv - fy * xv) / det;
    const dv = (xu * fy - yu * fx) / det;
    u -= du;
    v -= dv;
    if (Math.abs(du) + Math.abs(dv) < 1e-9) break;
  }
  return Number.isFinite(u) && Number.isFinite(v) ? [u, v] : null;
}

// Rough wavelength (µm) at which `frame` saw (ra, dec), from its footprint. null if unknown.
// The filter runs along the footprint's second edge: longest wavelength at the first corner's
// side, shortest at the far side, evenly in log(wavelength) (the filter's resolving power is
// constant). Points slightly outside the footprint are clamped.
export function estimateWavelength(frame, ra, dec) {
  const fp = frame?.footprint;
  const lo = frame?.wavelength_min_um ?? BAND_RANGES[frame?.detector]?.[0];
  const hi = frame?.wavelength_max_um ?? BAND_RANGES[frame?.detector]?.[1];
  if (!Array.isArray(fp) || fp.length !== 4 || !lo || !hi) return null;
  const ra0 = frame.center_ra ?? fp[0][0];
  const dec0 = frame.center_dec ?? fp[0][1];
  const quad = fp.map(([a, d]) => project(a, d, ra0, dec0));
  const uv = quadPosition(project(ra, dec, ra0, dec0), quad);
  if (!uv) return null;
  const v = Math.min(1, Math.max(0, uv[1]));
  return hi * (lo / hi) ** v;
}

// Up to `count` frames spread evenly across the wavelengths a band covers (using the estimated
// wavelength), so the spectrum has no big gaps. Frames without a footprint are spread in time.
export function spreadByWavelength(frames, ra, dec, count) {
  if (count <= 0) return [];
  if (frames.length <= count) return [...frames];
  const withWl = frames.map((f) => ({ f, wl: estimateWavelength(f, ra, dec) }));
  const known = withWl.filter((x) => x.wl != null);
  if (known.length < count) return spreadInTime(frames, count);
  const lo = Math.log(Math.min(...known.map((x) => x.wl)));
  const hi = Math.log(Math.max(...known.map((x) => x.wl)));
  const used = new Set();
  const out = [];
  for (let k = 0; k < count; k += 1) {
    const goal = count === 1 ? (lo + hi) / 2 : lo + ((hi - lo) * k) / (count - 1);
    let best = null;
    let bestD = Infinity;
    for (const x of known) {
      if (used.has(x.f)) continue;
      const d = Math.abs(Math.log(x.wl) - goal);
      if (d < bestD) {
        best = x;
        bestD = d;
      }
    }
    if (best) {
      used.add(best.f);
      out.push(best.f);
    }
  }
  return out.sort((a, b) => (a.mjd_start ?? 0) - (b.mjd_start ?? 0));
}

// Up to `count` frames spread evenly in time (always the first and last).
export function spreadInTime(frames, count) {
  if (count <= 0) return [];
  if (frames.length <= count) return [...frames];
  if (count <= 1) return [frames[Math.floor(frames.length / 2)]];
  const step = (frames.length - 1) / (count - 1);
  return [...new Set([...Array(count).keys()].map((i) => frames[Math.round(i * step)]))];
}

// How many images per band: a number for every band, or { 1: n, 2: n, ... }.
function countFor(perBand, band) {
  return typeof perBand === "number" ? perBand : perBand?.[band] ?? 0;
}

// For a fixed spot: frames grouped by band, then `perBand` of each spread across the band.
export function planSpotSpectrum(frames, { ra, dec }, perBand) {
  const out = [];
  for (const band of [1, 2, 3, 4, 5, 6]) {
    const inBand = frames.filter((f) => f.detector === band);
    out.push(...spreadByWavelength(inBand, ra, dec, countFor(perBand, band)));
  }
  return out;
}

// Split frames (sorted by time) into visits: runs with no gap longer than `gapDays`.
export function splitVisits(frames, gapDays = 30) {
  const sorted = [...frames].filter((f) => Number.isFinite(f.mjd_start)).sort((a, b) => a.mjd_start - b.mjd_start);
  const visits = [];
  for (const f of sorted) {
    const last = visits[visits.length - 1];
    if (last && f.mjd_start - last[last.length - 1].mjd_start <= gapDays) last.push(f);
    else visits.push([f]);
  }
  return visits;
}

// For a moving object: its brightness changes as it moves nearer or farther, so use only the visit
// (a few weeks of SPHEREx passing over it) closest to `mjd`, and spread each band's frames in time.
// Within a visit, SPHEREx steps the object across the filter, so time order is wavelength order.
export function planObjectSpectrum(frames, mjd, perBand) {
  const visits = splitVisits(frames);
  if (!visits.length) return { frames: [], visit: null };
  const dist = (v) => (mjd >= v[0].mjd_start && mjd <= v[v.length - 1].mjd_start ? 0 : Math.min(Math.abs(mjd - v[0].mjd_start), Math.abs(mjd - v[v.length - 1].mjd_start)));
  const visit = visits.reduce((best, v) => (dist(v) < dist(best) ? v : best));
  const out = [];
  for (const band of [1, 2, 3, 4, 5, 6]) {
    out.push(...spreadInTime(visit.filter((f) => f.detector === band), countFor(perBand, band)));
  }
  return { frames: out, visit: { start: visit[0].mjd_start, end: visit[visit.length - 1].mjd_start, bands: new Set(visit.map((f) => f.detector)).size } };
}

// Sky passes (six months each), labelled by the months they span. Used to colour the dots, so a
// star that varies (like Mira) shows as two different curves instead of a scatter.
export function passLabels(points, gapDays = 60) {
  const sorted = [...points].filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  const groups = [];
  for (const p of sorted) {
    const g = groups[groups.length - 1];
    if (g && p.t - g.end <= gapDays * 864e5) g.end = p.t;
    else groups.push({ start: p.t, end: p.t });
  }
  return groups;
}

export function passIndex(groups, t) {
  const i = groups.findIndex((g) => t >= g.start && t <= g.end);
  return i < 0 ? 0 : i;
}

// A few categorical colours for the sky passes (the site's lime, then sky blue, amber, rose).
export const PASS_COLORS = ["#a1cd3f", "#62b6e8", "#f0b44c", "#e07a9a"];

// Molecules whose dips (or glow) SPHEREx can pick out, and where to draw a marker for each, µm.
// The explanations are in the translation files (i18n/en.js, feature.<id>.name / .text).
export const FEATURES = [
  { id: "h2o", label: "H₂O", lines: [1.4, 1.9, 2.7] },
  { id: "ch4", label: "CH₄", lines: [1.65, 2.2, 3.3] },
  { id: "co", label: "CO", lines: [2.3, 4.6] },
  { id: "ice", label: "ice", lines: [3.05] },
  { id: "co2", label: "CO₂", lines: [4.27] },
];

// Width of the small cutouts measured for a spectrum, degrees (29 SPHEREx pixels: room for the
// aperture and the sky ring, and quick to fetch).
export const SPECTRUM_SIZE_DEG = 0.05;

export const WAVELENGTH_TICKS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

// Helpers for the brightness-over-time chart (components/LightCurve.jsx). Pure, tested in
// lightcurve.test.js.

// Round tick values covering [min, max], about `count` of them.
export function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(count, 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.75) ?? 10 * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

// Y range for the points (flux ± error), padded a little, starting at 0 when that's close.
export function valueRange(points) {
  const ok = points.filter((p) => p.status === "ok" && Number.isFinite(p.flux));
  if (!ok.length) return null;
  let lo = Math.min(...ok.map((p) => p.flux - (p.err || 0)));
  let hi = Math.max(...ok.map((p) => p.flux + (p.err || 0)));
  const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.1 || 1;
  lo -= pad;
  hi += pad;
  if (lo > 0 && lo < (hi - lo) * 0.6) lo = 0;
  return [lo, hi];
}

// Time range in ms, padded so dots at the ends aren't on the edge.
export function timeRange(points) {
  const t = points.map((p) => p.t).filter(Number.isFinite);
  if (!t.length) return null;
  let lo = Math.min(...t);
  let hi = Math.max(...t);
  const pad = (hi - lo) * 0.04 || 12 * 3600e3;
  return [lo - pad, hi + pad];
}

// Date ticks for a span: a few month starts for long spans, days for short ones.
export function timeTicks(lo, hi, count = 5) {
  const span = hi - lo;
  const day = 864e5;
  const out = [];
  if (span > 60 * day) {
    const d = new Date(lo);
    d.setUTCDate(1);
    d.setUTCHours(0, 0, 0, 0);
    const months = Math.max(1, Math.ceil(span / (30.4 * day) / count));
    while (d.getTime() <= hi) {
      if (d.getTime() >= lo) out.push(d.getTime());
      d.setUTCMonth(d.getUTCMonth() + months);
    }
  } else {
    const stepDays = Math.max(1, Math.ceil(span / day / count));
    const d = new Date(lo);
    d.setUTCHours(0, 0, 0, 0);
    while (d.getTime() <= hi) {
      if (d.getTime() >= lo) out.push(d.getTime());
      d.setUTCDate(d.getUTCDate() + stepDays);
    }
  }
  return out;
}

// One-hue ramp for wavelength (short = deep, long = bright), in the site's lime family, so the
// dots' colour says which slice of the band each measurement saw. t in 0..1.
const RAMP = [
  [58, 110, 44],
  [104, 158, 50],
  [161, 205, 63],
  [214, 236, 160],
];

export function rampColor(t) {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0.5)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  const c = RAMP[i].map((v, k) => Math.round(v + (RAMP[i + 1][k] - v) * f));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

export const RAMP_STOPS = RAMP.map((c) => `rgb(${c.join(", ")})`);

// Frames to measure: all of them up to `limit`, otherwise an even spread (always including the
// first and last). Returns indices.
export function measureOrder(count, limit) {
  if (count <= limit) return [...Array(count).keys()];
  const step = (count - 1) / (limit - 1);
  return [...new Set([...Array(limit).keys()].map((i) => Math.round(i * step)))];
}

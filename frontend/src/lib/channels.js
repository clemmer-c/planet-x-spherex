// SPHEREx's 102 wavelength channels, and picking the image nearest to one of them.
//
// Each of the six bands is cut into 17 channels, spaced evenly in log(wavelength) because the
// filter's resolving power is constant across a band: 6 x 17 = 102. (This is how the SPHEREx team
// describe the all-sky spectra: 102 channels from 0.75 to 5 µm.)
//
// SPHEREx doesn't take a picture "in channel 37". Every image is one band, and its filter changes
// colour across the detector, so a spot is seen at whatever wavelength the filter has where the
// spot lands. Over a six-month pass, SPHEREx steps each spot through every channel about once.
// So to show a spot "at 2.05 µm" over time, we take, for each visit, the image whose filter was
// closest to 2.05 µm at that spot, and say how close it was (the "gap"). The wavelength is
// estimated from the image outline IRSA lists (lib/spectrum.js, within ~1.5%), and the exact value
// is then read from the image itself once it's on screen (SpectralReadout).

import { BAND_RANGES } from "./bands.js";
import { estimateWavelength, splitVisits } from "./spectrum.js";

export const CHANNELS_PER_BAND = 17;
export const CHANNEL_COUNT = 6 * CHANNELS_PER_BAND;

// Channel 1-102 -> { channel, band, um (centre), lo, hi (edges), index (0-16 within the band) }
export function channelInfo(channel) {
  const ch = Math.min(CHANNEL_COUNT, Math.max(1, Math.round(channel)));
  const band = Math.ceil(ch / CHANNELS_PER_BAND);
  const index = (ch - 1) % CHANNELS_PER_BAND;
  const [blo, bhi] = BAND_RANGES[band];
  const ratio = bhi / blo;
  const lo = blo * ratio ** (index / CHANNELS_PER_BAND);
  const hi = blo * ratio ** ((index + 1) / CHANNELS_PER_BAND);
  return { channel: ch, band, index, lo, hi, um: Math.sqrt(lo * hi) };
}

// The channel whose range holds `um` (or the nearest one, outside SPHEREx's range).
export function channelForWavelength(um) {
  let best = 1;
  let bestD = Infinity;
  for (let ch = 1; ch <= CHANNEL_COUNT; ch += 1) {
    const c = channelInfo(ch);
    if (um >= c.lo && um < c.hi) return ch;
    const d = Math.abs(Math.log(um / c.um));
    if (d < bestD) {
      bestD = d;
      best = ch;
    }
  }
  return best;
}

export function isChannel(value) {
  return Number.isInteger(value) && value >= 1 && value <= CHANNEL_COUNT;
}

// A comfortable starting point: 2.2 µm, the classic infrared "K band" astronomers use.
export const DEFAULT_CHANNEL = channelForWavelength(2.2);

// How far, as a percentage of the wanted wavelength, an image's wavelength is from it.
export function gapPercent(um, wanted) {
  if (um == null || wanted == null) return null;
  return ((um - wanted) / wanted) * 100;
}

// Group frames (sorted oldest first) into visits for picking: "period" = planning period
// (~3.5 days), "pass" = six-month sky pass, "all" = no grouping.
function groupsFor(frames, mode) {
  if (mode === "all") return frames.map((f) => [f]);
  if (mode === "pass") return splitVisits(frames, 30);
  const groups = new Map();
  for (const f of frames) {
    const key = f.planning_period ?? f.obs_id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  return [...groups.values()];
}

// For each visit, the frame whose filter saw `positionFor(frame)` closest to `um`.
//
// positionFor(frame) -> { ra, dec } where the target is in that frame (fixed for a spot, moving
// for a comet). Each returned frame carries est_um (estimated wavelength there), gap_pct (how far
// from the wanted wavelength) and group_size (how many images the visit had).
// In "all" mode every frame is kept, each labelled with its gap. A visit with no image outlines
// keeps its first image, unlabelled.
export function pickByWavelength(frames, positionFor, um, mode = "period") {
  const sorted = [...frames].sort((a, b) => (a.mjd_start ?? 0) - (b.mjd_start ?? 0));
  const out = [];
  for (const group of groupsFor(sorted, mode)) {
    let best = null;
    for (const f of group) {
      const p = positionFor(f);
      const est = p ? estimateWavelength(f, p.ra, p.dec) : null;
      if (est == null) continue;
      const d = Math.abs(Math.log(est / um));
      if (!best || d < best.d) best = { f, est, d };
    }
    if (!best) {
      // No outline to estimate from (rare): keep the visit's first image; the readout under the
      // picture still measures its exact wavelength once it's shown.
      out.push({ ...group[0], est_um: null, gap_pct: null, group_size: group.length });
      continue;
    }
    out.push({ ...best.f, est_um: best.est, gap_pct: gapPercent(best.est, um), group_size: group.length });
  }
  return out;
}

// A false-colour for each wavelength, for the slider strip and the band legend. Infrared has no
// colour of its own, so like most infrared pictures we map short to blue and long to red.
export function wavelengthColor(um) {
  const t = Math.min(1, Math.max(0, Math.log(um / 0.75) / Math.log(5 / 0.75)));
  const hue = 250 - 250 * t; // 250 (violet-blue) -> 0 (red)
  return `hsl(${hue.toFixed(0)} 75% 58%)`;
}

// CSS gradient across the whole 0.75-5 µm range.
export function spectrumGradient(steps = 12) {
  const stops = [];
  for (let i = 0; i <= steps; i += 1) {
    const um = 0.75 * (5 / 0.75) ** (i / steps);
    stops.push(`${wavelengthColor(um)} ${((i / steps) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

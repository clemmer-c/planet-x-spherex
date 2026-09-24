// SPHEREx's six bands. Each is one detector behind a "linear variable filter": a strip of filter
// whose colour changes steadily across the detector, like a rainbow. So a band is a *range*, and
// any one spot in an image is seen in just a narrow slice of it (about 1/40th of the wavelength
// wide in bands 1-4, 1/120th in bands 5-6). Which slice depends on where the spot landed on the
// detector, so it changes from frame to frame. The backend reads the exact slice for the spot
// being viewed from each image's wavelength table (see /api/frame-info).

export const BAND_RANGES = {
  1: [0.75, 1.09],
  2: [1.1, 1.62],
  3: [1.63, 2.41],
  4: [2.42, 3.82],
  5: [3.83, 4.41],
  6: [4.42, 5.0],
};

export function bandRangeLabel(band) {
  const r = BAND_RANGES[band];
  return r ? `${r[0].toFixed(2)}–${r[1].toFixed(2)} µm` : "";
}

// Microns, with enough digits to show the difference between one frame and the next.
export function formatMicrons(um) {
  if (um == null || !Number.isFinite(um)) return "?";
  return `${um < 1 ? um.toFixed(3) : um.toFixed(2)} µm`;
}

// Where a measured wavelength sits in its band, 0 (short end) to 1 (long end). For the little
// "you are here" marker in the band strip.
export function positionInBand(band, um) {
  const r = BAND_RANGES[band];
  if (!r || um == null) return null;
  return Math.min(1, Math.max(0, (um - r[0]) / (r[1] - r[0])));
}

export function formatHoursSpan(hours) {
  if (hours == null) return null;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} minutes`;
  if (hours < 48) return `${hours.toFixed(1)} hours`;
  return `${(hours / 24).toFixed(1)} days`;
}

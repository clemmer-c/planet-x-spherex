// Calls to our FastAPI backend. Keep every URL the frontend uses in this one file.

const API_BASE = import.meta.env?.VITE_API_BASE ?? "";

// Field of view choices, degrees. A wider field shows more context and more pixels (so it looks
// less blocky) but each image takes longer to fetch from IRSA. The backend allows up to 1 degree
// (MAX_CUTOUT_SIZE_DEG); 0.25 matches its default.
export const FIELD_SIZES = [
  { value: 0.25, label: "0.25° · 146 px · fastest" },
  { value: 0.5, label: "0.5° · 293 px" },
  { value: 1, label: "1° · 585 px · slower" },
];
export const DEFAULT_FIELD_DEG = 0.25;

async function getJson(path, params, signal) {
  const res = await fetch(`${API_BASE}${path}?${params}`, { signal });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body.detail === "string" ? body.detail : body.detail?.message;
    throw new Error(detail || `Request failed (${res.status})`);
  }
  return res.json();
}

// group: "period" (one per planning period), "pass" (one per sky pass) or "all".
export function fetchFrames({ ra, dec, radius = 0.01, band, group = "period" }, { signal } = {}) {
  const params = new URLSearchParams({ ra, dec, radius, group });
  if (band) params.set("band", band);
  return getJson("/api/frames", params, signal);
  // -> { ra, dec, radius_deg, band, group, total_frames, count, frames: [...] }
}

// SPHEREx images of a comet, asteroid or planet. query = { name } or { naif_id }.
// Resolves to { object, frames, ... }. If the name matches several objects, rejects with an
// error whose `matches` lists them ({ name, type, naif_id, designation }).
export async function fetchObjectTrack(query, { band, group = "period" }, { signal } = {}) {
  const params = new URLSearchParams({ group });
  if (query.naif_id != null) params.set("naif_id", query.naif_id);
  else params.set("name", query.name);
  if (band) params.set("band", band);
  const res = await fetch(`${API_BASE}/api/objects/frames?${params}`, { signal });
  if (res.ok) return res.json();
  const body = await res.json().catch(() => ({}));
  const err = new Error(typeof body.detail === "string" ? body.detail : `Search failed (${res.status})`);
  err.matches = body.matches || null;
  err.status = res.status;
  throw err;
}

// One brightness scale for a whole sequence, measured on a reference frame.
export function fetchScale(frame, { ra, dec, size }, { signal } = {}) {
  const params = new URLSearchParams({ url: frame.access_url, ra, dec });
  if (size) params.set("size", size);
  return getJson("/api/scale", params, signal); // -> { vmin, vmax }
}

// The exact wavelength this frame saw at the spot -> { wavelength_um, bandwidth_um } (nulls if unknown).
// Uses the same cached cutout as the picture, so it's quick once the image has loaded.
export function fetchFrameInfo(frame, { ra, dec, size }, { signal } = {}) {
  const params = new URLSearchParams({ url: frame.access_url, ra, dec });
  if (size) params.set("size", size);
  return getJson("/api/frame-info", params, signal);
}

export function cutoutUrl(frame, { ra, dec, size, stretch = "asinh", vmin, vmax, subtractZodi = true }) {
  const params = new URLSearchParams({ url: frame.access_url, ra, dec, stretch, subtract_zodi: subtractZodi });
  if (size) params.set("size", size);
  if (vmin != null) params.set("vmin", vmin);
  if (vmax != null) params.set("vmax", vmax);
  return `${API_BASE}/api/cutout.png?${params}`;
}

// ---- Colour: three SPHEREx bands in the red, green and blue channels ----
// A colour image isn't tied to one frame's file: the backend looks up the nearest image in each
// band itself, so these take the frame's date (mjd_start) rather than its access_url.

export const COLOR_BANDS = [5, 3, 1]; // red, green, blue

function colorParams(frame, { ra, dec, size, bands = COLOR_BANDS, subtractZodi = true }) {
  const params = new URLSearchParams({ ra, dec, mjd: frame.mjd_start, bands: bands.join(",") });
  if (size) params.set("size", size);
  if (!subtractZodi) params.set("subtract_zodi", "false");
  return params;
}

// Per-channel display limits for a whole colour sequence -> { channels: [{band, vmin, vmax, ...}] }
export function fetchColorScale(frame, center, { signal } = {}) {
  return getJson("/api/color/scale", colorParams(frame, center), signal);
}

// For one colour frame: each channel's band, date and exact wavelength, and the time between them.
// -> { channels: [{ band, time_start, wavelength_um, bandwidth_um, available }], span_hours }
export function fetchColorInfo(frame, center, { signal } = {}) {
  return getJson("/api/color/info", colorParams(frame, center), signal);
}

export function colorUrl(frame, { stretch = "asinh", channels, ...center }) {
  const params = colorParams(frame, center);
  params.set("stretch", stretch);
  if (channels?.length === 3) {
    params.set("vmin", channels.map((c) => c.vmin).join(","));
    params.set("vmax", channels.map((c) => c.vmax).join(","));
  }
  return `${API_BASE}/api/color.png?${params}`;
}

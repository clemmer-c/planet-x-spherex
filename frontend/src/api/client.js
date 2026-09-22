// Calls to our FastAPI backend. Keep every URL the frontend uses in this one file.

const API_BASE = import.meta.env?.VITE_API_BASE ?? "";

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

export function cutoutUrl(frame, { ra, dec, size, stretch = "asinh", vmin, vmax, subtractZodi = true }) {
  const params = new URLSearchParams({ url: frame.access_url, ra, dec, stretch, subtract_zodi: subtractZodi });
  if (size) params.set("size", size);
  if (vmin != null) params.set("vmin", vmin);
  if (vmax != null) params.set("vmax", vmax);
  return `${API_BASE}/api/cutout.png?${params}`;
}

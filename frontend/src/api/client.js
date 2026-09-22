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

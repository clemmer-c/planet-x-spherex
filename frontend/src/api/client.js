// Calls to our FastAPI backend. Keep every URL the frontend uses in this one file.

const API_BASE = import.meta.env?.VITE_API_BASE ?? "";

export async function fetchFrames({ ra, dec, radius = 0.01, band }, { signal } = {}) {
  const params = new URLSearchParams({ ra, dec, radius });
  if (band) params.set("band", band);
  const res = await fetch(`${API_BASE}/api/frames?${params}`, { signal });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Image search failed (${res.status})`);
  }
  return res.json(); // { ra, dec, radius_deg, band, count, frames: [...] }
}

export function cutoutUrl(frame, { ra, dec, size, stretch = "asinh", vmin, vmax, subtractZodi = true }) {
  const params = new URLSearchParams({ url: frame.access_url, ra, dec, stretch, subtract_zodi: subtractZodi });
  if (size) params.set("size", size);
  if (vmin != null) params.set("vmin", vmin);
  if (vmax != null) params.set("vmax", vmax);
  return `${API_BASE}/api/cutout.png?${params}`;
}

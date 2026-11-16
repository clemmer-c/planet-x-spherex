// Zoom and pan for the picture viewer (components/SkyCanvas.jsx). Pure, tested in viewport.test.js.
//
// A view is { z, x, y }: zoom factor (1 = whole picture) and the offset of the picture's top-left
// corner from the viewer's, in screen pixels. The picture is drawn at (x, y) with size (w*z, h*z),
// and must always cover the viewer, so x is between w - w*z and 0 (same for y).

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 16;
export const HOME = Object.freeze({ z: 1, x: 0, y: 0 });

export function clampView(view, w, h) {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.z));
  const x = Math.min(0, Math.max(w - w * z, view.x));
  const y = Math.min(0, Math.max(h - h * z, view.y));
  return { z, x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}

// Zoom by `factor` keeping the point (px, py) of the viewer fixed under the pointer.
export function zoomAt(view, factor, px, py, w, h) {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.z * factor));
  const k = z / view.z;
  return clampView({ z, x: px - (px - view.x) * k, y: py - (py - view.y) * k }, w, h);
}

export function panBy(view, dx, dy, w, h) {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, w, h);
}

// The viewer point (px, py) as a fraction of the whole picture (0-1 both ways), or null outside.
export function toPicture(view, px, py, w, h) {
  const fx = (px - view.x) / (w * view.z);
  const fy = (py - view.y) / (h * view.z);
  return fx < 0 || fx > 1 || fy < 0 || fy > 1 ? null : { x: fx, y: fy };
}

// Zoom so that the picture point (fx, fy) is in the middle of the viewer.
export function centerOn(view, fx, fy, w, h) {
  return clampView({ ...view, x: w / 2 - fx * w * view.z, y: h / 2 - fy * h * view.z }, w, h);
}

// Round zoom factor for the on-screen label: "2×", "3.5×".
export function zoomLabel(z) {
  return `${z < 10 ? Math.round(z * 10) / 10 : Math.round(z)}×`;
}

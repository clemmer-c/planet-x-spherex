// What's on screen, kept in the address bar so a link opens the same view.
//
//   ?mode=spot&ra=269.44628&dec=4.7682&label=Barnard%27s+Star&spot=barnard&band=3&group=period
//    &fov=0.25&frame=2025W33_2C_0321_1&view=changes&lang=es
//   ?band=wl&ch=40&cmap=inferno&align=0     (102-channel picker, colour map, alignment off)
//   ?mode=object&obj=3I&featured=3i-atlas&oview=fixed&at=2025-12-14T17:26:00Z&band=3&frame=...
//
// Each part of the page writes only its own keys (writeUrl), with history.replaceState, so the
// Back button isn't filled with every frame step. On load the page reads them back: App the mode,
// target, band, group and field; the explorers the object and view; the player the frame and view
// (each once, with takeInitial, so later clicks aren't overridden).

const NUMBERS = new Set(["ra", "dec", "fov", "naif", "ch"]);
const ENUMS = {
  mode: ["spot", "object", "log", "methods", "about"],
  cmap: ["grey", "inferno"],
  align: ["0", "1"],
  group: ["period", "pass", "all"],
  view: ["picture", "changes", "compare"],
  oview: ["follow", "fixed"],
};

export function parseState(search) {
  const params = new URLSearchParams(search);
  const out = {};
  for (const [key, raw] of params) {
    const value = raw.trim();
    if (!value) continue;
    if (NUMBERS.has(key)) {
      const n = Number(value);
      if (Number.isFinite(n)) out[key] = n;
    } else if (key === "band") {
      if (value === "color" || value === "wl") out.band = value;
      else if (/^[1-6]$/.test(value)) out.band = Number(value);
    } else if (ENUMS[key]) {
      if (ENUMS[key].includes(value)) out[key] = value;
    } else {
      out[key] = value.slice(0, 200);
    }
  }
  if (out.ra != null && (out.ra < 0 || out.ra >= 360)) delete out.ra;
  if (out.dec != null && (out.dec < -90 || out.dec > 90)) delete out.dec;
  if (out.ch != null && !(Number.isInteger(out.ch) && out.ch >= 1 && out.ch <= 102)) delete out.ch;
  return out;
}

// The search string after applying `patch` (null or undefined removes a key). Coordinates are
// rounded to about 0.04″, which is plenty and keeps links short.
export function buildSearch(search, patch) {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null || value === "") params.delete(key);
    else if (key === "ra" || key === "dec") params.set(key, Number(value).toFixed(5));
    else params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function writeUrl(patch) {
  if (typeof window === "undefined") return;
  const next = buildSearch(window.location.search, patch);
  if (next === window.location.search) return;
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}${window.location.hash}`);
}

const initial = typeof window !== "undefined" ? parseState(window.location.search) : {};

// The state the page was opened with (read-only).
export function initialState() {
  return initial;
}

// One key of the opening state, handed out once.
export function takeInitial(key) {
  const value = initial[key];
  delete initial[key];
  return value;
}

// Did the visitor arrive on a shared link (anything beyond the language)?
export function openedWithState() {
  return Object.keys(initial).some((k) => k !== "lang");
}

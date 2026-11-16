// Turn an object name ("M42", "Vega", "NGC 253") into sky coordinates with Sesame, the name
// resolver run by CDS (Strasbourg), which asks SIMBAD, NED and VizieR.
//
// Since 9 November 2026 CDS's own servers are degraded by a cybersecurity incident, so we ask
// the mirrors CDS lists (https://cds.unistra.fr), in order, and use the first that knows the name.
// All three send "Access-Control-Allow-Origin: *", so the browser can ask them directly.

export const SESAME_MIRRORS = [
  "https://vizier.cfa.harvard.edu/viz-bin/nph-sesame/-oI/A?",
  "https://vizier.idia.ac.za/viz-bin/nph-sesame/-oI/A?",
  "https://cds.unistra.fr/cgi-bin/nph-sesame/-oI/A?",
];

// Sesame's plain-text answer -> { ra, dec } (degrees) or null. The position is on the first
// line starting "%J": "%J 83.82010000 -5.38760000 = 05 35 16.8 -05 23 15".
export function parseSesame(text) {
  const line = String(text)
    .split("\n")
    .find((l) => l.startsWith("%J "));
  if (!line) return null;
  const [ra, dec] = line.slice(3).trim().split(/\s+/).map(Number);
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || ra < 0 || ra >= 360 || dec < -90 || dec > 90) return null;
  return { ra, dec };
}

export async function resolveName(name, { signal, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  for (const base of SESAME_MIRRORS) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal?.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, timeoutMs);
    try {
      const res = await fetchImpl(base + encodeURIComponent(name), { signal: controller.signal });
      if (res.ok) {
        const found = parseSesame(await res.text());
        if (found) return found;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
  return null;
}

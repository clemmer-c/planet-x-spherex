// Parse sky coordinates typed by a user. Returns { ra, dec } in degrees, or null if the
// text isn't coordinates (then the caller treats it as an object name, like "M42").
//
// Accepted:
//   "127.69 -39.17"   "127.69, -39.17"             decimal degrees
//   "08:30:46.7 -39:10:39"                          sexagesimal (RA in hours)
//   "08h30m46.7s -39d10m39s"   "08 30 46.7 -39 10 39"

export function parseCoordinates(text) {
  if (typeof text !== "string") return null;
  const cleaned = text.trim().replace(/[hmsd:°'",]/gi, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (!tokens.every((t) => /^[+-]?\d+(\.\d+)?$/.test(t))) return null;

  let ra;
  let dec;
  if (tokens.length === 2) {
    ra = Number(tokens[0]);
    dec = Number(tokens[1]);
  } else if (tokens.length === 6) {
    const [h, m, s, dStr, dm, ds] = tokens;
    ra = (Number(h) + Number(m) / 60 + Number(s) / 3600) * 15;
    const sign = dStr.startsWith("-") ? -1 : 1; // handles "-00 30 00"
    dec = sign * (Math.abs(Number(dStr)) + Number(dm) / 60 + Number(ds) / 3600);
    if (Number(m) >= 60 || Number(s) >= 60 || Number(dm) >= 60 || Number(ds) >= 60) return null;
  } else {
    return null;
  }

  if (!(ra >= 0 && ra < 360 && dec >= -90 && dec <= 90)) return null;
  return { ra, dec };
}

export function formatRaDec({ ra, dec }, digits = 4) {
  return `RA ${ra.toFixed(digits)}°, Dec ${dec >= 0 ? "+" : ""}${dec.toFixed(digits)}°`;
}

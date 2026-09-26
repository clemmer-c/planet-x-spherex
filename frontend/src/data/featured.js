// Featured solar-system objects. Each was checked against real SPHEREx images on 2026-09-22:
// the object is clearly visible in the chosen band, and the chosen date shows it moving.
//
// query: what we send to /api/objects/frames (name or naif_id)
// band:  SPHEREx band that shows it best
// view:  "fixed" (watch it move across fixed stars) or "follow" (it stays centered)
// focus: date to start on (ISO); the frame closest to it is shown first
// Facts in `blurb` are kept to well-established history; the motion claims were measured on the
// fixed-sky frames: 3I/ATLAS 50 px in 1.8 h, Ceres 24 px in 5 h, Neptune 16 px in 8 days,
// Pluto 2.3 px in 23 h (1 px = 6.15 arcsec). Live numbers in the UI come from the data.
// The 3I/ATLAS carbon dioxide peak was measured with the Spectrum panel on 2026-09-26: about 460 mJy at
// 4.24 µm against 7 mJy of continuum (December 8-14, 2025 visit).
//
// kind and blurb are English; Spanish is in i18n/es.js as featured.<id>.kind / .blurb.

const featured = [
  {
    id: "3i-atlas",
    label: "3I/ATLAS",
    kind: "Interstellar comet",
    query: { name: "3I" },
    band: 3,
    view: "fixed",
    focus: "2025-12-14T17:26:00Z",
    blurb:
      "Only the third object ever seen passing through our solar system from interstellar space, " +
      "discovered on July 1, 2025. On December 14, 2025 SPHEREx caught it as a fuzzy comet moving " +
      "visibly across the stars in under two hours. Then open \"Spectrum\" and measure all 102 channels: " +
      "carbon dioxide gas glowing around it at 4.3 µm towers over everything else.",
  },
  {
    id: "pluto",
    label: "Pluto",
    kind: "Dwarf planet",
    query: { naif_id: 999 },
    band: 2,
    view: "fixed",
    focus: "2026-04-29T23:44:00Z",
    blurb:
      "Found in 1930 by Clyde Tombaugh, who was hunting for a predicted \"Planet X\" by flipping " +
      "between photographs of the same stars taken days apart. That is exactly what this site does. " +
      "Look closely: Pluto is so far away that it shifts only about two pixels in a day.",
  },
  {
    id: "neptune",
    label: "Neptune",
    kind: "Planet",
    query: { name: "Neptune" },
    band: 3,
    view: "fixed",
    focus: "2025-06-24T11:06:00Z",
    blurb:
      "The first planet found by mathematics: in 1846 Urbain Le Verrier worked out where an unseen " +
      "planet had to be to explain Uranus's strange motion, and Johann Galle found Neptune there. " +
      "Watch it creep across the stars over about a week.",
  },
  {
    id: "ceres",
    label: "Ceres",
    kind: "Dwarf planet, asteroid belt",
    query: { name: "Ceres" },
    band: 2,
    view: "fixed",
    focus: "2025-07-03T02:07:00Z",
    blurb:
      "The largest object in the asteroid belt, about 940 km across. It is close enough to move " +
      "noticeably against the background stars in a few hours.",
  },
  {
    id: "eros",
    label: "Eros",
    kind: "Near-Earth asteroid",
    query: { name: "Eros" },
    band: 2,
    view: "follow",
    focus: null,
    blurb:
      "A potato-shaped asteroid that comes relatively close to Earth, and the first asteroid ever " +
      "orbited by a spacecraft (NASA's NEAR Shoemaker, in 2000). Follow it across a year of SPHEREx images.",
  },
];

export default featured;

// Featured spots for "Spot on the sky": stars and brown dwarfs, to go with the solar-system
// objects in featured.js. The challenge names stars and brown dwarfs among the things that change
// between SPHEREx images.
//
// Positions are for 2026.0 (the middle of SPHEREx's first two years), worked out from SIMBAD's
// J2000 positions and proper motions (checked 2026-09-25). Barnard's Star and Luhman 16 move so
// fast across the sky that their catalogue J2000 positions are 4.5 and 2 arcminutes away from
// where SPHEREx sees them.
//
// target:  { ra, dec, label, fov? } to open (fov: how far to zoom the sky map, degrees)
// band:    "color" or a band number
// view:    "picture" or "changes" (the player's starting view)
// markers: points drawn on the sky map, [{ ra, dec, label }]
// lightCurve: open "Brightness over time" straight away
// kind, blurb and marker labels are English; Spanish is in i18n/es.js as spot.<id>.kind / .blurb /
// .marker<n>.

const featuredSpots = [
  {
    id: "barnard",
    label: "Barnard's Star",
    kind: "Fastest-moving star",
    target: { ra: 269.44628, dec: 4.7682, label: "Barnard's Star", fov: 0.4 },
    band: 3,
    view: "picture",
    lightCurve: false,
    markers: [
      { ra: 269.44628, dec: 4.7682, label: "Barnard's Star now (SPHEREx, 2026)" },
      { ra: 269.45387, dec: 4.67033, label: "Where it was in the early 1990s" },
    ],
    blurb:
      "A small red star just 6 light-years away, and the fastest-moving star in our sky: it crosses the width of the " +
      "full Moon in about 180 years. SPHEREx's visits so far are only seven months apart, when it moves about one pixel. " +
      "But the sky map's background (DSS) is made from photographs taken decades ago: near the bottom of the box, the " +
      "marked orange-and-blue dot is Barnard's Star where it was then, about 6 arcminutes south of where SPHEREx sees it " +
      "now. It even looks split in two colours, because the red and blue photographs were taken at different times.",
  },
  {
    id: "luhman16",
    label: "Luhman 16AB",
    kind: "Nearest brown dwarfs",
    target: { ra: 162.29535, dec: -53.31689, label: "Luhman 16AB" },
    band: 5,
    view: "picture",
    lightCurve: true,
    markers: [{ ra: 162.29535, dec: -53.31689, label: "Luhman 16AB (2026)" }],
    blurb:
      "The closest brown dwarfs to the Sun, a pair 6.5 light-years away found in 2013 (SPHEREx sees them as one dot, " +
      "in the middle). Brown dwarfs are 'failed stars', too small to shine by nuclear fusion, so they are cool and give " +
      "off most of their light in the infrared. SPHEREx measures them about 20 times brighter here in band 5 (4.1 µm) than " +
      "in band 1 (0.9 µm), the opposite of an ordinary star. Switch between band 1 and band 5 above: in band 1 the " +
      "middle dot is faint; in band 5 it's one of the brightest things in the picture. Open \"Spectrum\" for the whole curve.",
  },
  {
    id: "mira",
    label: "Mira",
    kind: "Famous variable star",
    target: { ra: 34.83663, dec: -2.97764, label: "Mira (omicron Ceti)" },
    band: 3,
    view: "picture",
    lightCurve: true,
    markers: [{ ra: 34.83663, dec: -2.97764, label: "Mira" }],
    blurb:
      "'The Wonderful': the first star found to change brightness, in 1596. It is a giant star that swells and shrinks " +
      "over about 11 months, brightening and fading a hundredfold in visible light. In the infrared it is one of the " +
      "brightest stars in the sky - so bright it overflows SPHEREx's detectors, and its brightness can't be measured here. " +
      "SPHEREx is built to map faint things; its brightness chart shows what that looks like.",
  },
];

export default featuredSpots;

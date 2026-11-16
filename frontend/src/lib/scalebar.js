// The scale bar and pixel note drawn on every frame, so blocky pixels read as "this is the
// telescope's real resolution" rather than "this image is broken".

export const PIXEL_SCALE_ARCSEC = 6.15; // SPHEREx: one pixel is 6.15 arcseconds of sky

// Round lengths, arcseconds. The short ones are for zoomed-in views (sizeDeg is then the width of
// sky actually visible).
const NICE_ARCSEC = [10, 20, 30, 60, 120, 300, 600, 900, 1200, 1800];

// The longest round length that fits in `maxFraction` of the image width.
// Returns { arcmin, fraction, label }: fraction is the bar's length as a share of the width.
export function scaleBar(sizeDeg, maxFraction = 0.34) {
  const fieldArcsec = sizeDeg * 3600;
  let best = NICE_ARCSEC[0];
  for (const s of NICE_ARCSEC) if (s <= fieldArcsec * maxFraction) best = s;
  return { arcmin: best / 60, fraction: best / fieldArcsec, label: best < 60 ? `${best}″` : `${best / 60}′` };
}

// How many SPHEREx pixels across a cutout of this width is.
export function pixelsAcross(sizeDeg) {
  return Math.round((sizeDeg * 3600) / PIXEL_SCALE_ARCSEC);
}

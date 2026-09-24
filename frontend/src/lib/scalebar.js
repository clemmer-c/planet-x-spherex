// The scale bar and pixel note drawn on every frame, so blocky pixels read as "this is the
// telescope's real resolution" rather than "this image is broken".

export const PIXEL_SCALE_ARCSEC = 6.15; // SPHEREx: one pixel is 6.15 arcseconds of sky

const NICE_ARCMIN = [1, 2, 5, 10, 15, 20, 30];

// The longest round length (in arcminutes) that fits in `maxFraction` of the image width.
// Returns { arcmin, fraction, label }: fraction is the bar's length as a share of the width.
export function scaleBar(sizeDeg, maxFraction = 0.34) {
  const fieldArcmin = sizeDeg * 60;
  let best = NICE_ARCMIN[0];
  for (const m of NICE_ARCMIN) if (m <= fieldArcmin * maxFraction) best = m;
  return { arcmin: best, fraction: best / fieldArcmin, label: `${best}′` };
}

// How many SPHEREx pixels across a cutout of this width is.
export function pixelsAcross(sizeDeg) {
  return Math.round((sizeDeg * 3600) / PIXEL_SCALE_ARCSEC);
}

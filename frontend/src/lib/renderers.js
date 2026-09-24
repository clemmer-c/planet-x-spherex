// How a frame becomes a picture. FramePlayer doesn't care whether it's showing one band in grey
// or three bands in colour; it just measures a scale once per sequence and asks for image URLs.
//
// measure(frame, center, { signal }) -> settings shared by every frame in the sequence
// url(frame, center, settings)       -> the <img> src for one frame
// info(frame, center, { signal })    -> what the frame measured (wavelength; for colour, each band's
//                                       date too), shown under the picture
//
// center is { ra, dec, size }: where to center the cutout and how wide it is, in degrees.

import {
  colorUrl,
  cutoutUrl,
  fetchColorInfo,
  fetchColorScale,
  fetchFrameInfo,
  fetchScale,
} from "../api/client.js";

export const greyRenderer = {
  key: "grey",
  measure: (frame, center, options) => fetchScale(frame, center, options),
  url: (frame, center, settings) => cutoutUrl(frame, { ...center, vmin: settings?.vmin, vmax: settings?.vmax }),
  info: (frame, center, options) => fetchFrameInfo(frame, center, options),
};

export const colorRenderer = {
  key: "color",
  measure: (frame, center, options) => fetchColorScale(frame, center, options),
  url: (frame, center, settings) => colorUrl(frame, { ...center, channels: settings?.channels }),
  info: (frame, center, options) => fetchColorInfo(frame, center, options),
};

export function rendererFor(band) {
  return band === "color" ? colorRenderer : greyRenderer;
}

// In colour mode the sequence is still driven by one band's image list (the green channel);
// the backend finds the matching images in the other two bands itself.
export const COLOR_DRIVER_BAND = 3;

export function apiBand(band) {
  return band === "color" ? COLOR_DRIVER_BAND : band;
}

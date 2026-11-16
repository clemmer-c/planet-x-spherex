// How a frame becomes a picture. FramePlayer doesn't care whether it's showing one band in grey
// or three bands in colour; it just measures a scale once per sequence and asks for image URLs.
//
// measure(frame, center, { signal }) -> settings shared by every frame in the sequence
// url(frame, center, settings, { align }) -> the picture's address for one frame; with align, lined
//                                       up with the sequence's reference frame (the one measured)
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
  measure: async (frame, center, options) => ({ ...(await fetchScale(frame, center, options)), ref: frame.access_url }),
  url: (frame, center, settings, { align = false } = {}) =>
    cutoutUrl(frame, { ...center, vmin: settings?.vmin, vmax: settings?.vmax, alignTo: align ? settings?.ref : null }),
  info: (frame, center, options) => fetchFrameInfo(frame, center, options),
};

export const colorRenderer = {
  key: "color",
  measure: async (frame, center, options) => ({ ...(await fetchColorScale(frame, center, options)), refMjd: frame.mjd_start }),
  url: (frame, center, settings, { align = false } = {}) =>
    colorUrl(frame, { ...center, channels: settings?.channels, alignMjd: align ? settings?.refMjd : null }),
  info: (frame, center, options) => fetchColorInfo(frame, center, options),
};

export function rendererFor(band) {
  return band === "color" ? colorRenderer : greyRenderer;
}

// In colour mode the sequence is still driven by one band's image list (the green channel);
// the backend finds the matching images in the other two bands itself.
export const COLOR_DRIVER_BAND = 3;

// "wl" is the 102-channel wavelength picker (lib/channels.js): its frames come from the band
// that holds the chosen channel.
export function apiBand(band, channel) {
  if (band === "wl") return channel ? Math.ceil(channel / 17) : COLOR_DRIVER_BAND;
  return band === "color" ? COLOR_DRIVER_BAND : band;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { COLOR_DRIVER_BAND, apiBand, colorRenderer, greyRenderer, rendererFor } from "./renderers.js";

const FRAME = {
  access_url: "https://irsa.ipac.caltech.edu/ibe/data/spherex/qr2/level2/x/level2_2025W20_2D_0192_2D3_spx.fits",
  mjd_start: 60811.648212,
  detector: 3,
};
const CENTER = { ra: 127.694, dec: -39.178 };

const query = (url) => new URL(url, "http://site").searchParams;

test("colour and grey are chosen by the band setting", () => {
  assert.equal(rendererFor("color"), colorRenderer);
  assert.equal(rendererFor(3), greyRenderer);
  assert.equal(rendererFor(null), greyRenderer);
});

test("colour still asks the API for one driving band", () => {
  assert.equal(apiBand("color"), COLOR_DRIVER_BAND);
  assert.equal(apiBand(5), 5);
  assert.equal(apiBand(undefined), undefined);
});

test("a grey frame is requested by its own file", () => {
  const params = query(greyRenderer.url(FRAME, CENTER, { vmin: 1, vmax: 9 }));
  assert.equal(params.get("url"), FRAME.access_url);
  assert.equal(params.get("vmin"), "1");
  assert.equal(params.get("vmax"), "9");
});

test("a colour frame is requested by date, because it combines three files", () => {
  const settings = { channels: [{ vmin: 1, vmax: 4 }, { vmin: 2, vmax: 5 }, { vmin: 3, vmax: 6 }] };
  const params = query(colorRenderer.url(FRAME, CENTER, settings));
  assert.equal(params.get("mjd"), String(FRAME.mjd_start));
  assert.equal(params.get("bands"), "5,3,1", "red is the longest wavelength");
  assert.equal(params.get("vmin"), "1,2,3");
  assert.equal(params.get("vmax"), "4,5,6");
  assert.equal(params.get("url"), null, "no single file to point at");
});

test("a colour frame without measured limits leaves them out", () => {
  const params = query(colorRenderer.url(FRAME, CENTER, null));
  assert.equal(params.get("vmin"), null);
  assert.equal(params.get("vmax"), null);
  assert.equal(params.get("mjd"), String(FRAME.mjd_start));
});

test("the field size is passed through to the picture", () => {
  const center = { ...CENTER, size: 1 };
  assert.equal(query(greyRenderer.url(FRAME, center, null)).get("size"), "1");
  assert.equal(query(colorRenderer.url(FRAME, center, null)).get("size"), "1");
});

test("both renderers can say what a frame measured", async () => {
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seen.push(url);
    return { ok: true, json: async () => ({}) };
  };
  try {
    await greyRenderer.info(FRAME, { ...CENTER, size: 0.5 });
    await colorRenderer.info(FRAME, { ...CENTER, size: 0.5 });
  } finally {
    globalThis.fetch = realFetch;
  }
  const [grey, colour] = seen.map((u) => new URL(u, "http://site"));
  assert.equal(grey.pathname, "/api/frame-info");
  assert.equal(grey.searchParams.get("url"), FRAME.access_url);
  assert.equal(grey.searchParams.get("size"), "0.5");
  assert.equal(colour.pathname, "/api/color/info");
  assert.equal(colour.searchParams.get("mjd"), String(FRAME.mjd_start));
});

test("alignment: grey frames name the reference file, colour frames its date", () => {
  const ref = { ...FRAME, access_url: FRAME.access_url.replace("0192", "0001"), mjd_start: 60800 };
  const grey = query(greyRenderer.url(FRAME, CENTER, { vmin: 1, vmax: 2, ref: ref.access_url }, { align: true }));
  assert.equal(grey.get("align_to"), ref.access_url);
  const off = query(greyRenderer.url(FRAME, CENTER, { vmin: 1, vmax: 2, ref: ref.access_url }));
  assert.equal(off.get("align_to"), null);
  const self = query(greyRenderer.url(FRAME, CENTER, { ref: FRAME.access_url }, { align: true }));
  assert.equal(self.get("align_to"), null, "the reference itself isn't moved");
  const colour = query(colorRenderer.url(FRAME, CENTER, { refMjd: 60800 }, { align: true }));
  assert.equal(colour.get("align_mjd"), "60800");
});

test("the wavelength picker's frames come from the band holding the channel", () => {
  assert.equal(apiBand("wl", 1), 1);
  assert.equal(apiBand("wl", 40), 3);
  assert.equal(apiBand("wl", 102), 6);
  assert.equal(rendererFor("wl"), greyRenderer);
});

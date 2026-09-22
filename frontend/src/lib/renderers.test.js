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

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSearch, parseState } from "./urlState.js";

test("parses and validates", () => {
  const s = parseState("?mode=spot&ra=269.44628&dec=4.7682&band=3&group=pass&fov=0.5&view=changes&label=Barnard%27s+Star");
  assert.deepEqual(s, { mode: "spot", ra: 269.44628, dec: 4.7682, band: 3, group: "pass", fov: 0.5, view: "changes", label: "Barnard's Star" });
  assert.deepEqual(parseState("?mode=hack&band=9&ra=400&dec=abc&view=x"), {});
  assert.equal(parseState("?band=color").band, "color");
});

test("builds, rounding coordinates and dropping empty keys", () => {
  const out = buildSearch("?lang=es&frame=abc", { ra: 269.446281234, dec: -4.1, frame: null, band: 3 });
  const p = new URLSearchParams(out);
  assert.equal(p.get("ra"), "269.44628");
  assert.equal(p.get("dec"), "-4.10000");
  assert.equal(p.get("frame"), null);
  assert.equal(p.get("lang"), "es");
  assert.equal(buildSearch("?a=1", { a: null }), "");
});

test("wavelength channel, colour map and alignment", () => {
  assert.deepEqual(parseState("?band=wl&ch=40&cmap=inferno&align=0"), { band: "wl", ch: 40, cmap: "inferno", align: "0" });
  assert.deepEqual(parseState("?ch=103&cmap=jet&align=maybe&ch=0"), {});
  assert.equal(parseState("?ch=2.5").ch, undefined);
});

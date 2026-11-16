import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANNEL_COUNT,
  DEFAULT_CHANNEL,
  channelForWavelength,
  channelInfo,
  gapPercent,
  isChannel,
  pickByWavelength,
} from "./channels.js";

test("102 channels tile 0.75-5 µm without gaps, 17 per band", () => {
  assert.equal(CHANNEL_COUNT, 102);
  assert.equal(channelInfo(1).band, 1);
  assert.equal(channelInfo(17).band, 1);
  assert.equal(channelInfo(18).band, 2);
  assert.equal(channelInfo(102).band, 6);
  assert.ok(Math.abs(channelInfo(1).lo - 0.75) < 1e-9);
  assert.ok(Math.abs(channelInfo(102).hi - 5.0) < 1e-9);
  for (let ch = 1; ch < 102; ch += 1) {
    const a = channelInfo(ch);
    const b = channelInfo(ch + 1);
    assert.ok(a.lo < a.um && a.um < a.hi);
    if (a.band === b.band) assert.ok(Math.abs(a.hi - b.lo) < 1e-9);
  }
});

test("wavelength to channel and back", () => {
  for (const ch of [1, 9, 17, 18, 40, 68, 69, 85, 86, 102]) assert.equal(channelForWavelength(channelInfo(ch).um), ch);
  assert.equal(channelForWavelength(0.1), 1);
  assert.equal(channelForWavelength(9), 102);
  assert.equal(channelInfo(DEFAULT_CHANNEL).band, 3);
  assert.ok(isChannel(5) && !isChannel(0) && !isChannel(103) && !isChannel(2.5));
});

test("gap is signed percent", () => {
  assert.equal(gapPercent(2.2, 2.0).toFixed(1), "10.0");
  assert.equal(gapPercent(null, 2), null);
});

// A frame whose footprint is a 1x1 degree square around (10, 0); the filter runs along the second
// edge, so the target's position up the square sets the wavelength it is seen at.
function frame(id, period, mjd, decOffset, band = 3) {
  const fp = [
    [10.5, -0.5 + decOffset],
    [9.5, -0.5 + decOffset],
    [9.5, 0.5 + decOffset],
    [10.5, 0.5 + decOffset],
  ];
  return { obs_id: id, planning_period: period, mjd_start: mjd, detector: band, footprint: fp, center_ra: 10, center_dec: decOffset };
}

test("picks, per visit, the image nearest the wanted wavelength", () => {
  const frames = [
    frame("a", "P1", 1, 0.4),
    frame("b", "P1", 1.1, 0.0),
    frame("c", "P1", 1.2, -0.4),
    frame("d", "P2", 5, 0.1),
    frame("e", "P2", 5.1, -0.4),
  ];
  const at = () => ({ ra: 10, dec: 0 });
  // The middle of the square is the middle of the band (log scale).
  const mid = Math.sqrt(1.63 * 2.41);
  const picked = pickByWavelength(frames, at, mid, "period");
  // In P2, d holds the target nearer the middle of the filter than e does.
  assert.deepEqual(picked.map((f) => f.obs_id), ["b", "d"]);
  assert.ok(Math.abs(picked[0].gap_pct) < 1);
  assert.equal(picked[0].group_size, 3);
  assert.ok(picked[1].est_um > 0);

  const all = pickByWavelength(frames, at, mid, "all");
  assert.equal(all.length, 5);
  const passes = pickByWavelength(frames, at, mid, "pass");
  assert.equal(passes.length, 1);
  assert.equal(passes[0].obs_id, "b");
});

test("a visit without image outlines keeps its first image, unlabelled", () => {
  const f = { obs_id: "x", planning_period: "P", mjd_start: 1, detector: 3 };
  const picked = pickByWavelength([f], () => ({ ra: 0, dec: 0 }), 2, "period");
  assert.equal(picked.length, 1);
  assert.equal(picked[0].est_um, null);
  assert.equal(picked[0].gap_pct, null);
});

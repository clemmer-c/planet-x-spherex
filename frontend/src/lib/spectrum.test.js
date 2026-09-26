import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateWavelength,
  planObjectSpectrum,
  planSpotSpectrum,
  passLabels,
  quadPosition,
  splitVisits,
  spreadByWavelength,
  spreadInTime,
} from "./spectrum.js";

// Three real band-3 images of Barnard's Star (IRSA SIA, September 2026), with the wavelength each
// one actually saw at the star, read from the image's own wavelength map (WCS-WAVE).
const BARNARD = { ra: 269.44628, dec: 4.7682 };
const REAL = [
  {
    "obs_id": "2025W33_2C_0321_1",
    "detector": 3,
    "mjd_start": 60902.864715,
    "wavelength_min_um": 1.6301,
    "wavelength_max_um": 2.4346,
    "center_ra": 268.3392351612341,
    "center_dec": 3.605493313117427,
    "footprint": [
      [
        266.69653579795886,
        5.4873426234454845
      ],
      [
        270.17289396836327,
        5.1712134803194605
      ],
      [
        269.99866614671987,
        1.6849316593965775
      ],
      [
        266.506199570841,
        2.0084661819566545
      ]
    ],
    "measured": 2.2995
  },
  {
    "obs_id": "2025W34_2B_0030_2",
    "detector": 3,
    "mjd_start": 60908.640682,
    "wavelength_min_um": 1.6301,
    "wavelength_max_um": 2.4346,
    "center_ra": 269.90848586726634,
    "center_dec": 5.2252176886201225,
    "footprint": [
      [
        268.2422734049173,
        7.090402028393114
      ],
      [
        271.73221324891256,
        6.807950514601017
      ],
      [
        271.5886031485622,
        3.3201640929815093
      ],
      [
        268.08859506745114,
        3.609638382785099
      ]
    ],
    "measured": 1.8695
  },
  {
    "obs_id": "2026W13_1A_0129_1",
    "detector": 3,
    "mjd_start": 61122.654126,
    "wavelength_min_um": 1.6301,
    "wavelength_max_um": 2.4346,
    "center_ra": 270.0835091518978,
    "center_dec": 3.0444471122061865,
    "footprint": [
      [
        271.86883505229906,
        1.3002602160011971
      ],
      [
        268.39176705257324,
        1.3302546114510985
      ],
      [
        268.2658447451716,
        4.819176011734997
      ],
      [
        271.784007910776,
        4.783910611391323
      ]
    ],
    "measured": 1.6156
  }
];

test("the footprint predicts the wavelength seen to within 1.5%", () => {
  for (const f of REAL) {
    const est = estimateWavelength(f, BARNARD.ra, BARNARD.dec);
    assert.ok(Math.abs(est - f.measured) / f.measured < 0.015, `${f.obs_id}: ${est} vs ${f.measured}`);
  }
});

test("no footprint, no estimate", () => {
  assert.equal(estimateWavelength({ detector: 3 }, 0, 0), null);
});

test("quadPosition inverts a square", () => {
  const [u, v] = quadPosition([0.25, 0.75], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.ok(Math.abs(u - 0.25) < 1e-9 && Math.abs(v - 0.75) < 1e-9);
});

// Synthetic band-3 frames whose footprint is shifted so the star falls at v = 0..1.
function fakeFrame(v, mjd) {
  const fp = [[-0.5, v], [0.5, v], [0.5, v - 1], [-0.5, v - 1]].map(([x, y]) => [(x + 360) % 360, y]);
  return { detector: 3, mjd_start: mjd, wavelength_min_um: 1.63, wavelength_max_um: 2.41, center_ra: 0, center_dec: v - 0.5, footprint: fp };
}

test("spreadByWavelength covers the band evenly", () => {
  const frames = [...Array(40).keys()].map((i) => fakeFrame((i % 20) / 19, 100 + i));
  const picked = spreadByWavelength(frames, 0, 0, 5);
  assert.equal(picked.length, 5);
  const wls = picked.map((f) => estimateWavelength(f, 0, 0)).sort((a, b) => a - b);
  assert.ok(wls[0] < 1.7 && wls[4] > 2.3, wls.join());
  assert.equal(new Set(picked).size, 5);
});

test("spreadInTime keeps both ends", () => {
  const frames = [...Array(10).keys()].map((i) => ({ i }));
  const picked = spreadInTime(frames, 4).map((f) => f.i);
  assert.deepEqual(picked, [0, 3, 6, 9]);
  assert.equal(spreadInTime(frames, 20).length, 10);
});

test("planSpotSpectrum takes up to N per band", () => {
  const frames = [
    ...[...Array(12).keys()].map((i) => ({ ...fakeFrame(i / 11, i), detector: 1 })),
    ...[...Array(3).keys()].map((i) => ({ ...fakeFrame(i / 2, i), detector: 5 })),
  ];
  const plan = planSpotSpectrum(frames, { ra: 0, dec: 0 }, 6);
  assert.equal(plan.filter((f) => f.detector === 1).length, 6);
  assert.equal(plan.filter((f) => f.detector === 5).length, 3);
});

test("visits split at long gaps, and the object plan uses the nearest visit", () => {
  const mk = (mjd, detector) => ({ mjd_start: mjd, detector });
  const frames = [mk(100, 1), mk(101, 2), mk(120, 3), mk(300, 1), mk(305, 4)];
  assert.deepEqual(splitVisits(frames).map((v) => v.length), [3, 2]);
  const plan = planObjectSpectrum(frames, 110, 4);
  assert.equal(plan.frames.length, 3);
  assert.equal(plan.visit.bands, 3);
  assert.equal(planObjectSpectrum(frames, 400, 4).visit.start, 300);
});

test("passLabels groups points into sky passes", () => {
  const day = 864e5;
  const pts = [0, 5, 10, 200, 210].map((d) => ({ t: d * day }));
  assert.equal(passLabels(pts).length, 2);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { addMark, frameKey, makeMark, removeMark, toSubmission } from "./flags.js";

const frame = (i) => ({
  obs_id: `obs${i}`,
  access_url: `https://irsa.ipac.caltech.edu/ibe/data/spherex/x/${i}.fits`,
  time_start: `2025-07-03T0${i}:00:00Z`,
  mjd_start: 60859 + i / 24,
});

test("one mark per frame, in time order", () => {
  let marks = [];
  marks = addMark(marks, makeMark(frame(3), { ra: 1, dec: 2 }));
  marks = addMark(marks, makeMark(frame(1), { ra: 1, dec: 2 }));
  marks = addMark(marks, makeMark(frame(3), { ra: 5, dec: 6 }));
  assert.deepEqual(marks.map((m) => m.key), ["obs1", "obs3"]);
  assert.equal(marks[1].ra, 5);
  assert.deepEqual(removeMark(marks, "obs1").map((m) => m.key), ["obs3"]);
  assert.equal(frameKey({ access_url: "u" }), "u");
});

test("submission shape matches the API", () => {
  const marks = [makeMark(frame(1), { ra: 1, dec: 2 })];
  const body = toSubmission(marks, { mode: "spot", band: 3, targetLabel: "M42", centerRa: 83.8, centerDec: -5.4 }, { name: "  Ada ", note: "" });
  assert.equal(body.name, "Ada");
  assert.equal(body.note, null);
  assert.equal(body.website, "");
  assert.deepEqual(Object.keys(body.detections[0]).sort(), ["access_url", "dec", "mjd", "obs_id", "ra", "time"]);
});

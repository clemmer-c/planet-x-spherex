import { test } from "node:test";
import assert from "node:assert/strict";
import { measureOrder, niceTicks, rampColor, timeRange, timeTicks, valueRange } from "./lightcurve.js";

test("nice ticks are round and cover the range", () => {
  assert.deepEqual(niceTicks(0, 100, 4), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(43, 91, 4), [50, 60, 70, 80, 90]);
  for (const [lo, hi] of [[0.3, 0.9], [120, 1340], [-5, 5]]) {
    const t = niceTicks(lo, hi, 4);
    assert.ok(t.length >= 3 && t.length <= 7, `${lo}-${hi}: ${t}`);
  }
  assert.ok(niceTicks(5, 5).length > 0);
  assert.deepEqual(niceTicks(NaN, 1), []);
});

test("value range pads, ignores unmeasured points, and starts at zero when close", () => {
  const pts = [
    { status: "ok", flux: 50, err: 2 },
    { status: "ok", flux: 80, err: 2 },
    { status: "saturated", flux: null },
  ];
  const [lo, hi] = valueRange(pts);
  assert.ok(lo < 48 && hi > 82);
  assert.equal(valueRange([{ status: "saturated" }]), null);
  const [lo2] = valueRange([{ status: "ok", flux: 10, err: 1 }, { status: "ok", flux: 12, err: 1 }]);
  assert.ok(lo2 > 0, "a narrow range far from zero isn't stretched to zero");
});

test("time range and ticks", () => {
  const day = 864e5;
  const t0 = Date.UTC(2025, 4, 1);
  const [lo, hi] = timeRange([{ t: t0 }, { t: t0 + 400 * day }]);
  assert.ok(lo < t0 && hi > t0 + 400 * day);
  const months = timeTicks(lo, hi);
  assert.ok(months.length >= 3 && months.length <= 8);
  for (const m of months) assert.equal(new Date(m).getUTCDate(), 1);
  const days = timeTicks(t0, t0 + 3 * day);
  assert.ok(days.length >= 3);
});

test("ramp colour is clamped", () => {
  assert.equal(rampColor(0), "rgb(58, 110, 44)");
  assert.equal(rampColor(1), "rgb(214, 236, 160)");
  assert.equal(rampColor(-5), rampColor(0));
});

test("measure order spreads evenly and keeps the ends", () => {
  assert.deepEqual(measureOrder(3, 10), [0, 1, 2]);
  const order = measureOrder(100, 5);
  assert.equal(order[0], 0);
  assert.equal(order.at(-1), 99);
  assert.equal(order.length, 5);
});

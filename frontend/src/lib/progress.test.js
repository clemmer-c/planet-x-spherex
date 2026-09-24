import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSeconds, progressFraction, progressStage } from "./progress.js";

test("progress rises but never finishes on its own", () => {
  assert.equal(progressFraction(0, 20), 0);
  const a = progressFraction(5, 20);
  const b = progressFraction(20, 20);
  const c = progressFraction(600, 20);
  assert.ok(a > 0 && a < b && b < c);
  assert.ok(b > 0.8 && b < 0.9);
  assert.equal(c, 0.95);
});

test("slow and very slow stages", () => {
  assert.equal(progressStage(10, 20), "normal");
  assert.equal(progressStage(31, 20), "slow");
  assert.equal(progressStage(81, 20), "very-slow");
});

test("seconds format", () => {
  assert.equal(formatSeconds(7.8), "7 s");
  assert.equal(formatSeconds(75), "1 min 15 s");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { preloadOrder } from "./frameCache.js";

test("preload starts at the frame on screen and works outward, ahead first", () => {
  assert.deepEqual(preloadOrder(0, 0), []);
  assert.deepEqual(preloadOrder(1, 0), [0]);
  const order = preloadOrder(10, 4);
  assert.equal(order[0], 4);
  assert.equal(order[1], 5);
  assert.equal(new Set(order).size, 10);
  assert.ok(order.indexOf(5) < order.indexOf(3));
  assert.ok(order.indexOf(3) < order.indexOf(9));
});

test("preload can be limited to a window", () => {
  const order = preloadOrder(200, 50, 12);
  assert.equal(order.length, 12);
  assert.ok(order.every((i) => Math.abs(i - 50) <= 12));
});

test("preload wraps around the end (playback loops)", () => {
  const order = preloadOrder(5, 4);
  assert.deepEqual(order.slice(0, 2), [4, 0]);
});

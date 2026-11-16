// Decoded pictures, shared by every player on the page, with a small priority download queue.
//
// The player draws frames onto a canvas from here instead of swapping <img> sources, so stepping,
// scrubbing and playback are instant once a frame is in: no network round trip, no decoding, no
// blank frame in between. The whole sequence is fetched in the background, nearest frames first
// (see want()), a few at a time so the free server isn't flooded.
//
// Each entry: { status: "loading" | "ready" | "error", bitmap, width, height, headers }.
// Pictures in another colour map are made from the grey one on demand and kept too.

import { applyColormap } from "./colormaps.js";

// Decoded RGBA, all players together: a 0.25° frame is ~85 kB decoded, a 1° frame ~1.4 MB. Less on
// phones and small devices (navigator.deviceMemory is in GB, where the browser tells us).
const DEVICE_GB = typeof navigator !== "undefined" && navigator.deviceMemory ? navigator.deviceMemory : 8;
const MAX_DECODED_BYTES = (DEVICE_GB <= 4 ? 64 : 160) * 1024 * 1024;
const CONCURRENCY = 4;

const entries = new Map(); // url -> entry
const colored = new Map(); // `${url}#${map}` -> canvas
let decodedBytes = 0;
let version = 0;
const listeners = new Set();

// Queue: url -> priority (lower first). Only URLs not yet started are in here.
const queue = new Map();
let running = 0;

function notify() {
  version += 1;
  for (const fn of listeners) fn(version);
}

let notifyScheduled = false;
function notifySoon() {
  if (notifyScheduled) return;
  notifyScheduled = true;
  const run = () => {
    notifyScheduled = false;
    notify();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}

// How many decoded frames of `pixels` x `pixels` fit comfortably in the memory budget, so a
// long or wide-field sequence isn't preloaded only to push its own first frames back out.
export function framesThatFit(pixels) {
  return Math.max(8, Math.floor((MAX_DECODED_BYTES * 0.8) / (pixels * pixels * 4)));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getVersion() {
  return version;
}

export function get(url) {
  const e = url ? entries.get(url) : undefined;
  if (e) {
    // Mark as recently used (Map keeps insertion order; re-insert moves it to the end).
    entries.delete(url);
    entries.set(url, e);
  }
  return e;
}

export function statusOf(url) {
  return url ? entries.get(url)?.status : undefined;
}

function evict() {
  for (const [url, e] of entries) {
    if (decodedBytes <= MAX_DECODED_BYTES) break;
    if (e.status !== "ready") continue;
    decodedBytes -= e.width * e.height * 4;
    e.bitmap?.close?.();
    entries.delete(url);
    for (const key of [...colored.keys()]) if (key.startsWith(`${url}#`)) colored.delete(key);
  }
}

async function decode(blob) {
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  // Very old browsers: fall back to an <img>.
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();
  return img;
}

async function fetchOne(url) {
  const entry = entries.get(url) ?? { status: "loading" };
  entries.set(url, entry);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const headers = {
      shift: res.headers.get("X-Align-Shift"),
      reference: res.headers.get("X-Reference-Kind"),
    };
    const bitmap = await decode(await res.blob());
    Object.assign(entry, { status: "ready", bitmap, width: bitmap.width, height: bitmap.height, headers });
    decodedBytes += bitmap.width * bitmap.height * 4;
    evict();
  } catch {
    entry.status = "error";
  }
  notifySoon();
  return entry;
}

function pump() {
  while (running < CONCURRENCY && queue.size) {
    let best = null;
    let bestP = Infinity;
    for (const [url, p] of queue) {
      if (p < bestP) {
        best = url;
        bestP = p;
      }
    }
    queue.delete(best);
    if (entries.has(best)) continue;
    running += 1;
    fetchOne(best).finally(() => {
      running -= 1;
      pump();
    });
  }
}

// Load one picture now (ahead of everything queued). Resolves to its entry.
export function load(url) {
  const e = entries.get(url);
  if (e && e.status !== "loading") return Promise.resolve(e);
  if (e) {
    return new Promise((resolve) => {
      const off = subscribe(() => {
        if (e.status !== "loading") {
          off();
          resolve(e);
        }
      });
    });
  }
  queue.delete(url);
  running += 1;
  return fetchOne(url).finally(() => {
    running -= 1;
    pump();
  });
}

// The order to fetch a sequence in: the frame on screen, then outward from it, a little more
// eagerly ahead (the direction playback goes) than behind.
export function preloadOrder(count, index, limit = count) {
  const out = [];
  if (!count) return out;
  out.push(index);
  for (let d = 1; out.length < Math.min(count, limit) && d < count; d += 1) {
    const ahead = (index + d) % count;
    if (!out.includes(ahead)) out.push(ahead);
    if (d % 2 === 0) {
      const behind = (index - d / 2 + count) % count;
      if (!out.includes(behind) && out.length < Math.min(count, limit)) out.push(behind);
    }
  }
  return out;
}

// Ask for a sequence's pictures, nearest to `index` first. Replaces the previous wish list of the
// same `owner` (a player), so frames it no longer needs aren't fetched.
const wishes = new Map(); // owner -> Set(url)
export function want(owner, urls, index, limit = urls.length) {
  const previous = wishes.get(owner) ?? new Set();
  const next = new Set();
  preloadOrder(urls.length, index, limit).forEach((i, rank) => {
    const url = urls[i];
    if (!url) return;
    next.add(url);
    if (!entries.has(url)) queue.set(url, Math.min(queue.get(url) ?? Infinity, rank));
  });
  for (const url of previous) {
    if (next.has(url)) continue;
    let wantedElsewhere = false;
    for (const [o, set] of wishes) if (o !== owner && set.has(url)) wantedElsewhere = true;
    if (!wantedElsewhere) queue.delete(url);
  }
  wishes.set(owner, next);
  pump();
}

export function release(owner) {
  want(owner, [], 0);
  wishes.delete(owner);
}

// A picture in a colour map, made from the grey one (null if it isn't decoded yet).
export function inColormap(url, map) {
  const e = entries.get(url);
  if (!e || e.status !== "ready") return null;
  if (!map || map === "grey") return e.bitmap;
  const key = `${url}#${map}`;
  let canvas = colored.get(key);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = e.width;
    canvas.height = e.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(e.bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, e.width, e.height);
    applyColormap(data.data, map);
    ctx.putImageData(data, 0, 0);
    colored.set(key, canvas);
  }
  return canvas;
}

// For tests.
export function _reset() {
  entries.clear();
  colored.clear();
  queue.clear();
  wishes.clear();
  decodedBytes = 0;
}

// Turn the frames in the player into a downloadable animation (GIF or video), made in the browser.
//
// Each frame is drawn on a canvas: the SPHEREx picture (enlarged with sharp pixels, so the true
// resolution is kept), the ring or marks shown on screen, a scale bar and compass, and a caption
// strip with the target, band, date and the image credit. The pictures come from our own server
// (same origin), so the canvas can be read back.
//
// GIF: encoded with gifenc (5 kB, MIT), loaded only when someone makes a GIF. Video: the browser's MediaRecorder records the canvas while
// we step through the frames in real time, so a video takes as long to make as it is to watch;
// Chrome and Firefox give WebM, Safari MP4.

import { applyColormap } from "./colormaps.js";

export const MAX_EXPORT_FRAMES = 80;
const CAPTION_H = 58;
const TARGET_SIZE = 540;

// How much to enlarge a picture `natural` pixels wide: a whole number (keeps pixels square and
// sharp), aiming for about TARGET_SIZE.
export function exportScale(natural) {
  if (!natural) return 1;
  return Math.max(1, Math.round(TARGET_SIZE / natural));
}

// Frames to include: every one up to `max`, else an even spread keeping the first and last.
export function exportIndices(count, max = MAX_EXPORT_FRAMES) {
  if (count <= max) return [...Array(count).keys()];
  const step = (count - 1) / (max - 1);
  return [...new Set([...Array(max).keys()].map((i) => Math.round(i * step)))];
}

export function videoMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined") return null;
  if (!HTMLCanvasElement.prototype.captureStream) return null;
  for (const type of ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"]) {
    if (MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return null;
}

export function loadImage(url, signal) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const abort = () => {
      img.src = "";
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // a frame IRSA couldn't cut out is skipped
    img.src = url;
  });
}

function sizesFor(img, smooth) {
  const scale = smooth ? Math.max(1, TARGET_SIZE / img.naturalWidth) : exportScale(img.naturalWidth);
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  return { w, h, H: h + CAPTION_H };
}

// Draw one frame. `frame`: { img, date, marker?: {x, y}, marks?: [{x, y, here}] }.
// `text`: { title, credit, counter(i, n) }; `bar`: { fraction, label } for the scale bar.
export function drawFrame(ctx, frame, { w, h, H }, { text, bar, smooth, index, count }) {
  ctx.fillStyle = "#001d16";
  ctx.fillRect(0, 0, w, H);
  ctx.imageSmoothingEnabled = Boolean(smooth);
  ctx.drawImage(frame.img, 0, 0, w, h);

  const unit = w / 540;
  // Ring around the object being followed.
  if (frame.marker) {
    ctx.strokeStyle = "#a1cd3f";
    ctx.lineWidth = Math.max(2, 2.5 * unit);
    ctx.beginPath();
    ctx.arc(frame.marker.x * w, frame.marker.y * h, 0.07 * w, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const m of frame.marks ?? []) {
    ctx.fillStyle = m.here ? "#f2d857" : "rgba(242, 216, 87, 0.6)";
    ctx.beginPath();
    ctx.arc(m.x * w, m.y * h, (m.here ? 5 : 3) * unit, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scale bar (bottom left of the picture) and compass (top right).
  ctx.font = `600 ${Math.round(13 * unit)}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = "alphabetic";
  const pad = 14 * unit;
  const barW = bar.fraction * w;
  ctx.fillStyle = "rgba(0, 20, 15, 0.7)";
  ctx.fillRect(pad - 6 * unit, h - pad - 26 * unit, barW + 12 * unit, 32 * unit);
  ctx.fillStyle = "#e9f2e4";
  ctx.fillRect(pad, h - pad - 4 * unit, barW, 3 * unit);
  ctx.fillText(bar.label, pad, h - pad - 10 * unit);
  const cx = w - pad - 4 * unit;
  const cy = pad + 30 * unit;
  ctx.strokeStyle = "#e9f2e4";
  ctx.lineWidth = 1.6 * unit;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - 22 * unit);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - 22 * unit, cy);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillText("N", cx, cy - 26 * unit);
  ctx.textAlign = "right";
  ctx.fillText("E", cx - 26 * unit, cy + 5 * unit);

  // Caption strip.
  ctx.fillStyle = "#013025";
  ctx.fillRect(0, h, w, CAPTION_H);
  ctx.fillStyle = "#a1cd3f";
  ctx.fillRect(0, h, w, 2);
  ctx.textAlign = "left";
  ctx.fillStyle = "#e9f2e4";
  ctx.font = `600 ${Math.round(15 * Math.min(1, unit + 0.1))}px Inter, system-ui, sans-serif`;
  // Title on the left, date on the right; shorten the title if they'd touch.
  const room = w - 36 - ctx.measureText(frame.date).width;
  let title = text.title;
  while (title.length > 4 && ctx.measureText(title).width > room) title = `${title.slice(0, -2).trimEnd()}…`;
  ctx.fillText(title, 12, h + 24);
  ctx.textAlign = "right";
  ctx.fillText(frame.date, w - 12, h + 24);
  ctx.font = `${Math.round(11.5 * Math.min(1, unit + 0.1))}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = "#a9c4b0";
  ctx.fillText(text.counter(index + 1, count), w - 12, h + 46);
  ctx.textAlign = "left";
  ctx.fillText(text.credit, 12, h + 46);
}

// A grey picture redrawn in a colour map (lib/colormaps.js), so the download matches the screen.
function recolor(img, map) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  applyColormap(data.data, map);
  ctx.putImageData(data, 0, 0);
  c.naturalWidth = c.width;
  c.naturalHeight = c.height;
  return c;
}

async function loadAll(frames, signal, onProgress) {
  const out = [];
  for (let k = 0; k < frames.length; k += 1) {
    let img = await loadImage(frames[k].url, signal);
    if (img && frames[k].colormap && frames[k].colormap !== "grey") img = recolor(img, frames[k].colormap);
    if (img) out.push({ ...frames[k], img });
    onProgress?.({ phase: "load", done: k + 1, total: frames.length });
  }
  if (!out.length) throw new Error("none");
  return out;
}

// frames: [{ url, date, marker?, marks? }] -> Blob (image/gif)
export async function makeGif(frames, options, { signal, onProgress } = {}) {
  const { GIFEncoder, applyPalette, quantize } = await import("gifenc");
  const loaded = await loadAll(frames, signal, onProgress);
  const size = sizesFor(loaded[0].img, options.smooth);
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const gif = GIFEncoder();
  for (let k = 0; k < loaded.length; k += 1) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    drawFrame(ctx, loaded[k], size, { ...options, index: k, count: loaded.length });
    const { data } = ctx.getImageData(0, 0, size.w, size.H);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), size.w, size.H, {
      palette,
      delay: options.delayMs,
      repeat: 0,
    });
    onProgress?.({ phase: "encode", done: k + 1, total: loaded.length });
    await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}

// Same frames recorded as a video -> { blob, extension }.
export async function makeVideo(frames, options, { signal, onProgress } = {}) {
  const mimeType = videoMimeType();
  if (!mimeType) throw new Error("unsupported");
  const loaded = await loadAll(frames, signal, onProgress);
  const size = sizesFor(loaded[0].img, options.smooth);
  const canvas = document.createElement("canvas");
  // Video encoders want even dimensions.
  canvas.width = size.w + (size.w % 2);
  canvas.height = size.H + (size.H % 2);
  const ctx = canvas.getContext("2d");
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => {
    recorder.onstop = r;
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  drawFrame(ctx, loaded[0], size, { ...options, index: 0, count: loaded.length });
  recorder.start(250);
  try {
    // Play through twice so a short sequence still makes a watchable clip, then hold the last frame.
    const loops = loaded.length < 12 ? 2 : 1;
    let step = 0;
    for (let loop = 0; loop < loops; loop += 1) {
      for (let k = 0; k < loaded.length; k += 1) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        drawFrame(ctx, loaded[k], size, { ...options, index: k, count: loaded.length });
        step += 1;
        onProgress?.({ phase: "record", done: step, total: loaded.length * loops });
        await wait(options.delayMs);
      }
    }
    await wait(600);
  } finally {
    recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
  }
  await stopped;
  const type = mimeType.split(";")[0];
  return { blob: new Blob(chunks, { type }), extension: type === "video/mp4" ? "mp4" : "webm" };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// "Barnard's Star", band 3 -> "spherex-barnards-star-band3"
export function fileStem(label, band) {
  const slug = String(label || "sky")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `spherex-${slug || "sky"}-${band === "color" ? "colour" : `band${band}`}`;
}

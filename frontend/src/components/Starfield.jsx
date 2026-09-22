import { useEffect, useRef } from "react";

// Faint, slowly drifting stars behind the page. Two tiled layers drift at different speeds for
// a hint of depth. Tiles are drawn once on a canvas with a fixed seed, so the sky looks the same
// on every visit. The drift is pure CSS and stops for visitors who prefer reduced motion.
const TILE = 512;

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Mostly white stars, some tinted with the palette's teal and pale lime.
const TINTS = ["255,255,255", "255,255,255", "255,255,255", "173,226,214", "204,229,143"];

function drawTile(seed, count, maxRadius, maxAlpha) {
  const canvas = document.createElement("canvas");
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i += 1) {
    const r = 0.3 + rand() ** 3 * maxRadius; // many tiny stars, few bigger ones
    const alpha = 0.15 + rand() * maxAlpha;
    ctx.fillStyle = `rgba(${TINTS[Math.floor(rand() * TINTS.length)]},${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(rand() * TILE, rand() * TILE, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.toDataURL("image/png");
}

export default function Starfield() {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const far = drawTile(7, 220, 0.9, 0.45);
    const near = drawTile(42, 60, 1.6, 0.6);
    if (far) el.style.setProperty("--stars-far", `url(${far})`);
    if (near) el.style.setProperty("--stars-near", `url(${near})`);
  }, []);

  return (
    <div ref={ref} className="starfield" aria-hidden="true">
      <div className="starfield-layer starfield-far" />
      <div className="starfield-layer starfield-near" />
    </div>
  );
}

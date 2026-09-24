import { PIXEL_SCALE_ARCSEC, pixelsAcross, scaleBar } from "../lib/scalebar.js";

// Drawn over every frame: a scale bar, which way is north and east, and the size of one pixel.
// SPHEREx's pixels are large (6.15 arcsec), so a small cutout looks blocky; saying so makes it
// read as the telescope's real resolution rather than a broken image.
export default function FrameOverlay({ sizeDeg }) {
  const bar = scaleBar(sizeDeg);
  return (
    <div className="frame-overlay" aria-hidden="true">
      <div className="overlay-scale">
        <span className="overlay-scale-bar" style={{ width: `${(bar.fraction * 100).toFixed(2)}%` }} />
        <span className="overlay-chip">{bar.label}</span>
      </div>
      <svg className="overlay-compass" viewBox="0 0 40 40">
        <path d="M34 34V10M34 34H10" />
        <path d="M30 14l4-5 4 5M14 30l-5 4 5 4" />
        <text x="34" y="7">N</text>
        <text x="4" y="37">E</text>
      </svg>
      <span className="overlay-chip overlay-pixel">
        1 px = {PIXEL_SCALE_ARCSEC}″ · {pixelsAcross(sizeDeg)} px across
      </span>
    </div>
  );
}

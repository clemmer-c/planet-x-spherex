import { useEffect, useState } from "react";
import { cutoutUrl } from "../api/client.js";
import TimeSlider from "./TimeSlider.jsx";

// Blink comparator: shows one SPHEREx cutout at a time and can play through them.
export default function FramePlayer({ frames, target, cutoutSizeDeg = 0.1 }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(700);

  // New search: go back to the first frame.
  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [frames]);

  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % frames.length), intervalMs);
    return () => clearInterval(id);
  }, [playing, intervalMs, frames.length]);

  // TODO(milestone 1): pick one vmin/vmax for the whole sequence so brightness doesn't flicker.
  const urlFor = (frame) => cutoutUrl(frame, { ra: target.ra, dec: target.dec, size: cutoutSizeDeg });

  // Warm the browser cache with the next frame so playback is smooth.
  useEffect(() => {
    if (frames.length > 1) new Image().src = urlFor(frames[(index + 1) % frames.length]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, frames]);

  if (!frames.length) return null;
  const frame = frames[index];

  return (
    <section className="frame-player">
      <img src={urlFor(frame)} alt={`SPHEREx band ${frame.detector ?? "?"} image, ${frame.time_start ?? ""}`} />
      <TimeSlider frames={frames} index={index} onChange={setIndex} />
      <button type="button" onClick={() => setPlaying((p) => !p)} disabled={frames.length < 2}>
        {playing ? "Pause" : "Play"}
      </button>
      <label>
        Speed
        <select value={intervalMs} onChange={(e) => setIntervalMs(Number(e.target.value))}>
          <option value={1500}>Slow</option>
          <option value={700}>Normal</option>
          <option value={300}>Fast</option>
        </select>
      </label>
    </section>
  );
}

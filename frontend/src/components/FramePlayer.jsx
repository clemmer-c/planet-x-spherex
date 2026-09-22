import { useEffect, useMemo, useRef, useState } from "react";
import { cutoutUrl, fetchScale } from "../api/client.js";
import TimeSlider from "./TimeSlider.jsx";

const PRELOAD_AHEAD = 3;

// Blink comparator: shows one SPHEREx cutout at a time and can play through them.
//
// centerFor(frame) -> { ra, dec }   where to center that frame's cutout
// markerFor(frame) -> { x, y }|null where to draw a ring, as fractions of the image (0.5 = middle)
// initialIndex                      frame to show first when `frames` changes
// details(frame)                    optional extra info shown under the slider
//
// All frames share one brightness scale (measured on the first frame that works), so any
// change you see between frames is in the sky, not in the display settings.
export default function FramePlayer({ frames, centerFor, markerFor, initialIndex = 0, details, onIndexChange }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(700);
  const [scale, setScale] = useState({ status: "loading", vmin: null, vmax: null });
  const [imageStatus, setImageStatus] = useState({}); // index -> "loaded" | "error"
  const statusRef = useRef(imageStatus);
  statusRef.current = imageStatus;
  const centerRef = useRef(centerFor);
  centerRef.current = centerFor;

  // New frame list: go to the starting frame, then measure the shared scale.
  useEffect(() => {
    setIndex(Math.min(Math.max(initialIndex, 0), Math.max(frames.length - 1, 0)));
    setPlaying(false);
    setImageStatus({});
    if (!frames.length) return undefined;
    const controller = new AbortController();
    setScale({ status: "loading", vmin: null, vmax: null });
    // Measure on the starting frame; if IRSA can't cut that one out, try the next couple.
    const order = [initialIndex, ...frames.keys()].filter((i, k, all) => i < frames.length && all.indexOf(i) === k);
    const tryAt = async (k) => {
      const frame = frames[order[k]];
      try {
        return await fetchScale(frame, centerRef.current(frame), { signal: controller.signal });
      } catch (err) {
        if (err.name === "AbortError" || k + 1 >= Math.min(order.length, 3)) throw err;
        return tryAt(k + 1);
      }
    };
    tryAt(0)
      .then(({ vmin, vmax }) => setScale({ status: "ready", vmin, vmax }))
      .catch((err) => {
        // Fall back to per-frame scaling: still usable, brightness may flicker.
        if (err.name !== "AbortError") setScale({ status: "failed", vmin: null, vmax: null });
      });
    return () => controller.abort();
  }, [frames, initialIndex]);

  // Tell the parent which frame is showing (the sky map and the fixed-sky view use it).
  const onIndexRef = useRef(onIndexChange);
  onIndexRef.current = onIndexChange;
  useEffect(() => {
    if (frames[index]) onIndexRef.current?.(frames[index], index);
  }, [frames, index]);

  const urls = useMemo(
    () => frames.map((frame) => cutoutUrl(frame, { ...centerRef.current(frame), vmin: scale.vmin, vmax: scale.vmax })),
    [frames, scale.vmin, scale.vmax],
  );
  const scaleKnown = scale.status !== "loading";

  const markStatus = (i, status) => setImageStatus((s) => (s[i] === status ? s : { ...s, [i]: status }));

  // Preload the next few frames so playback doesn't stall.
  useEffect(() => {
    if (!scaleKnown) return;
    for (let step = 1; step <= PRELOAD_AHEAD && step < frames.length; step += 1) {
      const i = (index + step) % frames.length;
      if (statusRef.current[i]) continue;
      const img = new Image();
      img.onload = () => markStatus(i, "loaded");
      img.onerror = () => markStatus(i, "error");
      img.src = urls[i];
    }
  }, [index, urls, scaleKnown, frames.length]);

  // Playback: move to the next frame that has loaded, skipping frames that failed.
  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    const id = setInterval(() => {
      setIndex((current) => {
        for (let step = 1; step < frames.length; step += 1) {
          const i = (current + step) % frames.length;
          const status = statusRef.current[i];
          if (status === "error") continue;
          return status === "loaded" ? i : current; // not loaded yet: wait a tick
        }
        return current;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, intervalMs, frames.length]);

  if (!frames.length) return null;
  const frame = frames[Math.min(index, frames.length - 1)];
  const status = imageStatus[index];
  const marker = markerFor ? markerFor(frame) : null;

  return (
    <section className="frame-player">
      <div className="frame-view">
        {!scaleKnown && <p>Preparing images…</p>}
        {scaleKnown && status === "error" && (
          <p role="alert">IRSA couldn't make a cutout for this frame. Try the next one.</p>
        )}
        {scaleKnown && status !== "error" && (
          <div className="frame-image">
            <img
              key={urls[index]}
              src={urls[index]}
              onLoad={() => markStatus(index, "loaded")}
              onError={() => markStatus(index, "error")}
              alt={`SPHEREx band ${frame.detector ?? "?"} image from ${frame.time_start ?? "unknown date"}`}
            />
            {marker && status === "loaded" && (
              <svg className="frame-marker" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <circle cx={marker.x * 100} cy={marker.y * 100} r="7" fill="none" strokeWidth="0.8" />
              </svg>
            )}
          </div>
        )}
        {scaleKnown && status === undefined && <p aria-live="polite">Loading image…</p>}
      </div>
      {scale.status === "failed" && (
        <p>Couldn't measure a shared brightness scale, so each frame is scaled on its own.</p>
      )}
      <TimeSlider frames={frames} index={index} onChange={setIndex} />
      {details && details(frame, index)}
      <button type="button" onClick={() => setPlaying((p) => !p)} disabled={frames.length < 2 || !scaleKnown}>
        {playing ? "Pause" : "Play"}
      </button>
      <label>
        Speed{" "}
        <select value={intervalMs} onChange={(e) => setIntervalMs(Number(e.target.value))}>
          <option value={1500}>Slow</option>
          <option value={700}>Normal</option>
          <option value={300}>Fast</option>
        </select>
      </label>
    </section>
  );
}

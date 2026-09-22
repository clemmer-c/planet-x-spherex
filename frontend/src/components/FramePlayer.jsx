import { useEffect, useMemo, useRef, useState } from "react";
import TimeSlider from "./TimeSlider.jsx";
import { greyRenderer } from "../lib/renderers.js";

const PRELOAD_AHEAD = 3;

// Blink comparator: shows one SPHEREx cutout at a time and can play through them.
//
// centerFor(frame) -> { ra, dec }   where to center that frame's cutout
// markerFor(frame) -> { x, y }|null where to draw a ring, as fractions of the image (0.5 = middle)
// initialIndex                      frame to show first when `frames` changes
// details(frame)                    optional extra info shown under the slider
// renderer                          how a frame becomes a picture (grey or colour), see lib/renderers.js
//
// All frames share one brightness scale (measured on the first frame that works), so any
// change you see between frames is in the sky, not in the display settings.
export default function FramePlayer({
  frames,
  centerFor,
  markerFor,
  initialIndex = 0,
  details,
  onIndexChange,
  renderer = greyRenderer,
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(700);
  const [scale, setScale] = useState({ status: "loading", settings: null });
  const [imageStatus, setImageStatus] = useState({}); // index -> "loaded" | "error"
  const statusRef = useRef(imageStatus);
  statusRef.current = imageStatus;
  const lastShownRef = useRef(null);
  const centerRef = useRef(centerFor);
  centerRef.current = centerFor;
  const rendererRef = useRef(renderer);
  rendererRef.current = renderer;

  // New frame list: go to the starting frame, then measure the shared scale.
  useEffect(() => {
    setIndex(Math.min(Math.max(initialIndex, 0), Math.max(frames.length - 1, 0)));
    setPlaying(false);
    setImageStatus({});
    lastShownRef.current = null;
    if (!frames.length) return undefined;
    const controller = new AbortController();
    setScale({ status: "loading", settings: null });
    // Measure on the starting frame; if IRSA can't cut that one out, try the next couple.
    const order = [initialIndex, ...frames.keys()].filter((i, k, all) => i < frames.length && all.indexOf(i) === k);
    const tryAt = async (k) => {
      const frame = frames[order[k]];
      try {
        return await rendererRef.current.measure(frame, centerRef.current(frame), { signal: controller.signal });
      } catch (err) {
        if (err.name === "AbortError" || k + 1 >= Math.min(order.length, 3)) throw err;
        return tryAt(k + 1);
      }
    };
    tryAt(0)
      .then((settings) => setScale({ status: "ready", settings }))
      .catch((err) => {
        // Fall back to per-frame scaling: still usable, brightness may flicker.
        if (err.name !== "AbortError") setScale({ status: "failed", settings: null });
      });
    return () => controller.abort();
  }, [frames, initialIndex, renderer.key]);

  // Tell the parent which frame is showing (the sky map and the fixed-sky view use it).
  const onIndexRef = useRef(onIndexChange);
  onIndexRef.current = onIndexChange;
  useEffect(() => {
    if (frames[index]) onIndexRef.current?.(frames[index], index);
  }, [frames, index]);

  const urls = useMemo(
    () => frames.map((frame) => renderer.url(frame, centerRef.current(frame), scale.settings)),
    [frames, renderer, scale.settings],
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
  // While the next frame loads, keep the last one that loaded on screen underneath it, so stepping
  // through frames never flashes to black.
  if (status === "loaded") lastShownRef.current = index;
  const under = lastShownRef.current;
  const showUnder = under != null && under !== index && under < urls.length && status !== "loaded";

  const step = (delta) => {
    setPlaying(false);
    setIndex((i) => (i + delta + frames.length) % frames.length);
  };

  return (
    <section className="frame-player">
      <div className="frame-view">
        {!scaleKnown && <div className="frame-skeleton" aria-live="polite">Preparing images…</div>}
        {scaleKnown && status === "error" && (
          <div className="frame-error" role="alert">
            IRSA couldn't make a cutout for this frame. Try the next one.
          </div>
        )}
        {scaleKnown && status !== "error" && (
          <div className="frame-image">
            {showUnder && <img className="frame-under" src={urls[under]} alt="" aria-hidden="true" />}
            <img
              key={urls[index]}
              className={status === "loaded" ? "is-loaded" : "is-loading"}
              src={urls[index]}
              onLoad={() => markStatus(index, "loaded")}
              onError={() => markStatus(index, "error")}
              alt={
                renderer.key === "color"
                  ? `SPHEREx colour image from ${frame.time_start ?? "unknown date"}`
                  : `SPHEREx band ${frame.detector ?? "?"} image from ${frame.time_start ?? "unknown date"}`
              }
            />
            {marker && status === "loaded" && (
              <svg className="frame-marker" viewBox="0 0 100 100" aria-hidden="true">
                <circle className="ring" cx={marker.x * 100} cy={marker.y * 100} r="7" />
                <circle className="ring-pulse" cx={marker.x * 100} cy={marker.y * 100} r="7" />
              </svg>
            )}
            {status === undefined && (
              <span className="frame-loading" aria-live="polite">
                Loading…
              </span>
            )}
          </div>
        )}
      </div>
      {scale.status === "failed" && (
        <p className="muted small">Couldn't measure a shared brightness scale, so each frame is scaled on its own.</p>
      )}
      <TimeSlider frames={frames} index={index} onChange={(i) => { setPlaying(false); setIndex(i); }} />
      <div className="player-controls">
        <button type="button" className="btn btn-icon" onClick={() => step(-1)} disabled={frames.length < 2} aria-label="Previous frame">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <button
          type="button"
          className="btn btn-primary btn-play"
          onClick={() => setPlaying((p) => !p)}
          disabled={frames.length < 2 || !scaleKnown}
        >
          {playing ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>
          )}
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn btn-icon" onClick={() => step(1)} disabled={frames.length < 2} aria-label="Next frame">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <div className="speed" role="radiogroup" aria-label="Playback speed">
          {[
            [1500, "Slow"],
            [700, "Normal"],
            [300, "Fast"],
          ].map(([ms, label]) => (
            <button key={ms} type="button" role="radio" aria-checked={intervalMs === ms} onClick={() => setIntervalMs(ms)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {details && details(frame, index)}
    </section>
  );
}

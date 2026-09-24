import { useEffect, useMemo, useRef, useState } from "react";
import TimeSlider from "./TimeSlider.jsx";
import FrameOverlay from "./FrameOverlay.jsx";
import SpectralReadout from "./SpectralReadout.jsx";
import SearchProgress from "./SearchProgress.jsx";
import { greyRenderer } from "../lib/renderers.js";
import { DEFAULT_FIELD_DEG } from "../api/client.js";

const PRELOAD_AHEAD = 3;

// Blink comparator: shows one SPHEREx cutout at a time and can play through them.
//
// centerFor(frame) -> { ra, dec, size } where to center that frame's cutout, and how wide (degrees)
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
  // Crisp true pixels (default) or smoothed for display. Smoothing hides SPHEREx's real
  // resolution, so it's opt-in and labelled as display only.
  const [smooth, setSmooth] = useState(false);
  // What each frame measured (wavelength, and for colour each band's date): index -> { status, data }
  const [infos, setInfos] = useState({});

  // New frame list: go to the starting frame, then measure the shared scale.
  useEffect(() => {
    setIndex(Math.min(Math.max(initialIndex, 0), Math.max(frames.length - 1, 0)));
    setPlaying(false);
    setImageStatus({});
    setInfos({});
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

  // Once a frame's picture has loaded (so its cutout is in the server cache), ask what it measured.
  // Not while playing: the readout only matters when you stop on a frame.
  const loadedNow = imageStatus[index] === "loaded";
  useEffect(() => {
    if (!loadedNow || playing || infos[index] || !frames[index]) return undefined;
    const controller = new AbortController();
    const frame = frames[index];
    setInfos((s) => ({ ...s, [index]: { status: "loading" } }));
    rendererRef.current
      .info(frame, centerRef.current(frame), { signal: controller.signal })
      .then((data) => setInfos((s) => ({ ...s, [index]: { status: "ready", data } })))
      .catch((err) => {
        setInfos((s) => {
          const next = { ...s };
          if (err.name === "AbortError") delete next[index];
          else next[index] = { status: "error" };
          return next;
        });
      });
    return () => controller.abort();
    // infos is read only to skip frames already measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, loadedNow, playing, frames]);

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
  const sizeDeg = centerFor(frame)?.size ?? DEFAULT_FIELD_DEG;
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
        {!scaleKnown && (
          <div className="frame-skeleton">
            <SearchProgress
              label="Preparing images…"
              expectedSeconds={sizeDeg >= 1 ? 12 : 6}
              typical={sizeDeg >= 1 ? "usually 5–15 s" : "usually 3–8 s"}
              slowNote="IRSA is taking longer than usual to cut out this image. Still working…"
              verySlowNote="IRSA seems busy right now. It usually recovers within a minute or two; you can keep waiting or try a smaller field of view."
            />
          </div>
        )}
        {scaleKnown && status === "error" && (
          <div className="frame-error" role="alert">
            IRSA couldn't make a cutout for this frame. Try the next one.
          </div>
        )}
        {scaleKnown && status !== "error" && (
          <div className={`frame-image${smooth ? " is-smooth" : ""}`}>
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
            <FrameOverlay sizeDeg={sizeDeg} />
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
      <div className="view-options">
        <div className="speed" role="radiogroup" aria-label="How pixels are drawn">
          <button type="button" role="radio" aria-checked={!smooth} onClick={() => setSmooth(false)}>
            Sharp pixels
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={smooth}
            onClick={() => setSmooth(true)}
            title="Blends neighbouring pixels on screen. The data is unchanged: each real SPHEREx pixel is still 6.15″."
          >
            Smoothed
          </button>
        </div>
        {smooth && <span className="muted small">Smoothed for display only. Real detail is 6.15″ per pixel.</span>}
      </div>
      <SpectralReadout kind={renderer.key} band={frame.detector} info={infos[index]} />
      {details && details(frame, index)}
    </section>
  );
}

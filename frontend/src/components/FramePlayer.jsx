import { useEffect, useMemo, useRef, useState } from "react";
import TimeSlider from "./TimeSlider.jsx";
import FrameOverlay from "./FrameOverlay.jsx";
import FrameAnnotations from "./FrameAnnotations.jsx";
import SpectralReadout from "./SpectralReadout.jsx";
import SearchProgress from "./SearchProgress.jsx";
import ChangesPanel from "./ChangesPanel.jsx";
import KnownObjectsPanel from "./KnownObjectsPanel.jsx";
import FlagPanel from "./FlagPanel.jsx";
import LightCurve from "./LightCurve.jsx";
import Spectrum from "./Spectrum.jsx";
import ShareBar from "./ShareBar.jsx";
import { greyRenderer } from "../lib/renderers.js";
import { DEFAULT_FIELD_DEG, diffUrl, fetchChanges, fetchKnown, fetchReference } from "../api/client.js";
import { addMark, frameKey, makeMark } from "../lib/flags.js";
import { projectToImage, unprojectFromImage } from "../lib/tracking.js";
import { describeShift } from "../lib/motion.js";
import { writeUrl } from "../lib/urlState.js";
import { useI18n } from "../i18n/I18n.jsx";
import { formatSpan } from "../i18n/core.js";

const PRELOAD_AHEAD = 3;
const VIEWS = ["picture", "changes", "compare"];
const SPEEDS = [
  [1500, "slow"],
  [700, "normal"],
  [300, "fast"],
];

// Keys typed into a text box, a menu or a slider are theirs, not ours.
function typingInto(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT") return !["checkbox", "button", "submit", "reset"].includes(el.type);
  return tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

// Blink comparator: shows one SPHEREx cutout at a time and can play through them.
//
// centerFor(frame) -> { ra, dec, size } where to center that frame's cutout, and how wide (degrees)
// targetFor(frame) -> { ra, dec }       what's being looked at in that frame (brightness is measured
//                                       there); defaults to the centre
// markerFor(frame) -> { x, y }|null     where to draw a ring, as fractions of the image (0.5 = middle)
// initialIndex                          frame to show first when `frames` changes
// initialView                           "picture" (default), "changes" or "compare"
// changesAvailable                      { ok, reason }: "What changed" needs a fixed patch of sky
// flagContext                           { mode, targetLabel } for "Flag something that moved"
// subject, lightCurveOpen               what "Brightness over time" measures ("the object"...), and
//                                       whether that chart starts open
// details(frame)                        optional extra info shown under the slider
// renderer                              how a frame becomes a picture (grey or colour), see lib/renderers.js
// spectrum                              { planner, subject, kind } for the "Spectrum" panel (components/Spectrum.jsx)
// initialFrameKey                       obs_id of the frame to open on (from a shared link), beats initialIndex
// autoPlay                              start playing as soon as the pictures are ready (the landing demo)
// onPlayingChange(playing)              told when playback starts or stops
// active                                this player is the one on screen: it owns the keyboard shortcuts
//                                       and writes its frame and view to the address bar
// title, label                          caption and file name for "Download animation"
// onPicture({ url, marker, date })      told each time a new picture is on screen (the landing
//                                       demo shows it in the banner at the top of the page)
//
// All frames share one brightness scale (measured on the first frame that works), so any
// change you see between frames is in the sky, not in the display settings.
export default function FramePlayer({
  frames,
  centerFor,
  targetFor,
  markerFor,
  initialIndex = 0,
  initialView = "picture",
  changesAvailable = { ok: true },
  flagContext,
  subject,
  lightCurveOpen = false,
  details,
  onIndexChange,
  renderer = greyRenderer,
  spectrum,
  initialFrameKey = null,
  autoPlay = false,
  onPlayingChange,
  active = true,
  title,
  label,
  onPicture,
}) {
  const { t, dateFmt } = useI18n();
  const rootRef = useRef(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(700);
  const [scale, setScale] = useState({ status: "loading", settings: null });
  const [statusByUrl, setStatusByUrl] = useState({}); // image URL -> "loaded" | "error"
  const statusRef = useRef(statusByUrl);
  statusRef.current = statusByUrl;
  const lastShownRef = useRef(null);
  const centerRef = useRef(centerFor);
  centerRef.current = centerFor;
  const targetRef = useRef(targetFor);
  targetRef.current = targetFor;
  const rendererRef = useRef(renderer);
  rendererRef.current = renderer;
  // Crisp true pixels (default) or smoothed for display. Smoothing hides SPHEREx's real
  // resolution, so it's opt-in and labelled as display only.
  const [smooth, setSmooth] = useState(false);
  // What each frame measured (wavelength, and for colour each band's date): index -> { status, data }
  const [infos, setInfos] = useState({});
  const [view, setView] = useState(changesAvailable.ok && VIEWS.includes(initialView) ? initialView : "picture");
  const [announcement, setAnnouncement] = useState("");
  // The "usual sky" for "What changed": { status: idle|loading|ready|error, id, framesUsed, passes, error }
  const [reference, setReference] = useState({ status: "idle" });
  // Per frame (frameKey): known objects, and in "What changed" the leftover spots.
  const [known, setKnown] = useState({});
  const [changes, setChanges] = useState({});
  const [showKnown, setShowKnown] = useState(true);
  const [showAllSpots, setShowAllSpots] = useState(false);
  const [compareIndex, setCompareIndex] = useState(null);
  const [split, setSplit] = useState(50);
  const [flagging, setFlagging] = useState(false);
  const [marks, setMarks] = useState([]);

  // New frame list: go to the starting frame, then measure the shared scale.
  const startIndex = useMemo(() => {
    const byKey = initialFrameKey ? frames.findIndex((f) => frameKey(f) === initialFrameKey) : -1;
    return byKey >= 0 ? byKey : Math.min(Math.max(initialIndex, 0), Math.max(frames.length - 1, 0));
    // The key only matters for the first frame list it's given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, initialIndex]);

  useEffect(() => {
    setIndex(startIndex);
    setPlaying(false);
    setStatusByUrl({});
    setInfos({});
    setKnown({});
    setChanges({});
    setReference({ status: "idle" });
    setCompareIndex(null);
    setMarks([]);
    setFlagging(false);
    lastShownRef.current = null;
    if (!frames.length) return undefined;
    const controller = new AbortController();
    setScale({ status: "loading", settings: null });
    // Measure on the starting frame; if IRSA can't cut that one out, try the next couple.
    const order = [startIndex, ...frames.keys()].filter((i, k, all) => i < frames.length && all.indexOf(i) === k);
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
  }, [frames, startIndex, renderer.key]);

  useEffect(() => {
    if (!changesAvailable.ok && view === "changes") setView("picture");
  }, [changesAvailable.ok, view]);

  // Tell the parent which frame is showing (the sky map and the fixed-sky view use it).
  const onIndexRef = useRef(onIndexChange);
  onIndexRef.current = onIndexChange;
  useEffect(() => {
    if (frames[index]) onIndexRef.current?.(frames[index], index);
  }, [frames, index]);

  const pictureUrls = useMemo(
    () => frames.map((frame) => renderer.url(frame, centerRef.current(frame), scale.settings)),
    [frames, renderer, scale.settings],
  );
  const diffUrls = useMemo(
    () =>
      reference.status === "ready"
        ? frames.map((frame) => diffUrl(frame, centerRef.current(frame), reference.id))
        : null,
    [frames, reference],
  );
  const urls = view === "changes" ? diffUrls : pictureUrls;
  const ready = view === "changes" ? reference.status === "ready" : scale.status !== "loading";

  // "What changed" needs the usual sky of this patch: gather it once, the first time it's asked for.
  // The request is kept in a ref rather than cancelled by this effect, because setting "loading"
  // re-runs the effect; it's cancelled when the frames change or the player goes away.
  const band = frames[0]?.detector;
  const referenceRequest = useRef(null);
  useEffect(() => {
    if (view !== "changes" || reference.status !== "idle" || !frames.length || !band) return;
    const controller = new AbortController();
    referenceRequest.current?.abort();
    referenceRequest.current = controller;
    setReference({ status: "loading" });
    fetchReference(centerRef.current(frames[0]), band, { signal: controller.signal })
      .then((r) => setReference({ status: "ready", id: r.ref_id, framesUsed: r.frames_used, passes: r.passes }))
      .catch((err) => {
        if (err.name !== "AbortError") setReference({ status: "error", error: err.message });
      });
  }, [view, reference.status, frames, band]);
  useEffect(() => () => referenceRequest.current?.abort(), [frames]);

  const markStatus = (url, status) => setStatusByUrl((s) => (s[url] === status ? s : { ...s, [url]: status }));

  // Preload the next few frames so playback doesn't stall.
  useEffect(() => {
    if (!ready || !urls) return;
    for (let step = 1; step <= PRELOAD_AHEAD && step < frames.length; step += 1) {
      const url = urls[(index + step) % frames.length];
      if (statusRef.current[url]) continue;
      const img = new Image();
      img.onload = () => markStatus(url, "loaded");
      img.onerror = () => markStatus(url, "error");
      img.src = url;
    }
  }, [index, urls, ready, frames.length]);

  const currentUrl = urls?.[index];
  const loadedNow = currentUrl != null && statusByUrl[currentUrl] === "loaded";
  const key = frames[index] ? frameKey(frames[index]) : null;

  // Once a frame's picture has loaded (so its cutout is in the server cache), ask what it measured.
  // Not while playing: the readout only matters when you stop on a frame.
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

  // Known objects (and, in "What changed", the leftover spots) for the frame on screen.
  useEffect(() => {
    if (!loadedNow || playing || !key) return undefined;
    const frame = frames[index];
    const center = centerRef.current(frame);
    const controller = new AbortController();
    if (view === "changes") {
      if (changes[key] || reference.status !== "ready") return undefined;
      setChanges((s) => ({ ...s, [key]: { status: "loading" } }));
      fetchChanges(frame, center, reference.id, { signal: controller.signal })
        .then((data) => setChanges((s) => ({ ...s, [key]: { status: "ready", data } })))
        .catch((err) =>
          setChanges((s) => {
            const next = { ...s };
            if (err.name === "AbortError") delete next[key];
            else next[key] = { status: "error", error: err.message };
            return next;
          }),
        );
    } else {
      if (known[key] || !showKnown) return undefined;
      setKnown((s) => ({ ...s, [key]: { status: "loading" } }));
      fetchKnown(frame, center, { signal: controller.signal })
        .then((data) => setKnown((s) => ({ ...s, [key]: { status: "ready", objects: data.objects } })))
        .catch((err) =>
          setKnown((s) => {
            const next = { ...s };
            if (err.name === "AbortError") delete next[key];
            else next[key] = { status: "error", error: err.message };
            return next;
          }),
        );
    }
    return () => controller.abort();
    // changes/known are read only to skip frames already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedNow, playing, key, view, reference, showKnown, frames, index]);

  // Playback: move to the next frame that has loaded, skipping frames that failed.
  useEffect(() => {
    if (!playing || frames.length < 2 || !urls) return undefined;
    const id = setInterval(() => {
      setIndex((current) => {
        for (let step = 1; step < frames.length; step += 1) {
          const i = (current + step) % frames.length;
          const status = statusRef.current[urls[i]];
          if (status === "error") continue;
          return status === "loaded" ? i : current; // not loaded yet: wait a tick
        }
        return current;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, intervalMs, frames.length, urls]);

  // The landing demo: start playing once the first picture is on screen; stop when it's switched off.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoPlay) {
      if (autoStarted.current) setPlaying(false);
      autoStarted.current = false;
      return;
    }
    if (!autoStarted.current && loadedNow && frames.length > 1) {
      autoStarted.current = true;
      setPlaying(true);
    }
  }, [autoPlay, loadedNow, frames.length]);

  const onPictureRef = useRef(onPicture);
  onPictureRef.current = onPicture;
  useEffect(() => {
    if (!loadedNow || !onPictureRef.current || !frames[index]) return;
    onPictureRef.current({
      url: currentUrl,
      marker: markerFor ? markerFor(frames[index]) : null,
      time: frames[index].time_start,
    });
  }, [loadedNow, currentUrl, frames, index, markerFor]);

  const onPlayingRef = useRef(onPlayingChange);
  onPlayingRef.current = onPlayingChange;
  useEffect(() => {
    onPlayingRef.current?.(playing);
  }, [playing]);

  // Keep the frame and view in the address bar, so "Copy link" opens exactly this.
  useEffect(() => {
    if (!active || !frames[index]) return;
    writeUrl({ frame: frames[index].obs_id ?? null, view: view === "picture" ? null : view });
  }, [active, frames, index, view]);

  // Keyboard: left/right arrows step, space plays or pauses. Only for the player on screen, and
  // not while typing or when a button has focus (space presses that button).
  const keyState = useRef({});
  keyState.current = { frames, ready, view, flagging };
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typingInto(e.target)) return;
      if (!rootRef.current || rootRef.current.offsetParent === null) return; // hidden
      if (document.querySelector("[data-modal-open]")) return;
      const { frames: list, ready: ok, view: v } = keyState.current;
      if (list.length < 2) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        setPlaying(false);
        const delta = e.key === "ArrowRight" ? 1 : -1;
        setIndex((i) => (i + delta + list.length) % list.length);
      } else if ((e.key === " " || e.key === "k") && !["BUTTON", "SUMMARY", "INPUT", "A"].includes(e.target.tagName)) {
        if (!ok || v === "compare") return;
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // For screen readers: say which frame this is, and how the target moved since the last one.
  // Only when stopped on a frame; while playing, only that it's playing.
  const lastAnnounced = useRef(null);
  useEffect(() => {
    if (!frames[index]) return;
    if (playing) {
      setAnnouncement(t("player.srPlaying", { n: frames.length }));
      lastAnnounced.current = null;
      return;
    }
    const frame = frames[index];
    if (lastAnnounced.current === frameKey(frame)) return;
    lastAnnounced.current = frameKey(frame);
    const parts = [
      t("player.srFrame", {
        i: index + 1,
        n: frames.length,
        date: frame.time_start ? dateFmt({ dateStyle: "medium", timeStyle: "short" }).format(new Date(frame.time_start)) : t("player.dateUnknown"),
      }),
    ];
    const prev = index > 0 ? frames[index - 1] : null;
    if (prev && targetRef.current && markerFor) {
      const shift = describeShift(targetRef.current(prev), targetRef.current(frame));
      const hours = (Date.parse(frame.time_start) - Date.parse(prev.time_start)) / 3.6e6;
      if (shift && shift.pixels >= 0.5) {
        parts.push(
          t("player.srMoved", {
            px: shift.pixels < 10 ? shift.pixels.toFixed(1) : Math.round(shift.pixels),
            arcsec: Math.round(shift.arcsec),
            dir: t(`dir.${shift.compass}`),
            time: formatSpan(t, hours),
          }),
        );
      } else if (shift) {
        parts.push(t("player.srStill"));
      }
    }
    setAnnouncement(parts.join(" "));
    // t/dateFmt change with the language; re-announcing then isn't needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, playing, frames, markerFor]);

  // What "What changed" found, once it's in, for screen readers too.
  const changeSummary = useMemo(() => {
    if (view !== "changes") return "";
    const c = frames[index] ? changes[frameKey(frames[index])] : null;
    if (c?.status !== "ready") return "";
    const unexplained = c.data.residuals.filter((r) => r.unexplained).length;
    const knownNames = (c.data.known ?? []).filter((o) => o.likely_visible).map((o) => o.name);
    return [
      unexplained ? t("player.srUnexplained", { n: unexplained }) : t("player.srNothingNew"),
      knownNames.length ? t("player.srKnown", { names: knownNames.slice(0, 4).join(", ") }) : "",
    ]
      .filter(Boolean)
      .join(" ");
  }, [view, changes, frames, index, t]);

  if (!frames.length) return null;
  const frame = frames[Math.min(index, frames.length - 1)];
  const center = centerFor(frame);
  const status = currentUrl ? statusByUrl[currentUrl] : undefined;
  const marker = markerFor ? markerFor(frame) : null;
  const sizeDeg = center?.size ?? DEFAULT_FIELD_DEG;
  const shortDate = dateFmt({ year: "numeric", month: "short", day: "numeric" });
  // While the next frame loads, keep the last one that loaded on screen underneath it, so stepping
  // through frames never flashes to black.
  if (status === "loaded") lastShownRef.current = currentUrl;
  const under = lastShownRef.current;
  const showUnder = under != null && under !== currentUrl && status !== "loaded";

  const cmpIndex = compareIndex ?? (index === 0 ? frames.length - 1 : 0);
  const cmpFrame = frames[cmpIndex];

  const frameChanges = view === "changes" ? changes[key] : null;
  const frameKnown =
    view === "changes"
      ? frameChanges?.status === "ready"
        ? { status: "ready", objects: frameChanges.data.known }
        : frameChanges
      : known[key];

  const step = (delta) => {
    setPlaying(false);
    setIndex((i) => (i + delta + frames.length) % frames.length);
  };

  const onPictureClick = (event) => {
    if (!flagging || view === "compare") return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    markAt(frame, unprojectFromImage(x, y, center.ra, center.dec, sizeDeg));
  };
  const markAt = (f, point) => setMarks((m) => addMark(m, makeMark(f, point)));

  const dateText = frame.time_start ? shortDate.format(new Date(frame.time_start)) : t("player.dateUnknown");
  const altText =
    view === "changes"
      ? t("player.altChanges", { band: frame.detector ?? "?", date: dateText })
      : renderer.key === "color"
        ? t("player.altColor", { date: dateText })
        : t("player.altGrey", { band: frame.detector ?? "?", date: dateText });

  // For "Download animation": the frames of the current view, with the ring and marks drawn in.
  const exportFrames = () => {
    const list = view === "changes" ? diffUrls : pictureUrls;
    const stamp = dateFmt({ year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return frames.map((f, i) => {
      const c = centerRef.current(f);
      const k = frameKey(f);
      return {
        url: list?.[i],
        date: f.time_start ? `${stamp.format(new Date(f.time_start))} UTC` : "",
        marker: markerFor ? markerFor(f) : null,
        marks: marks
          .map((m) => ({ ...projectToImage(m.ra, m.dec, c.ra, c.dec, c.size ?? sizeDeg), here: m.key === k }))
          .filter((m) => Number.isFinite(m.x)),
      };
    });
  };
  const bandName = renderer.key === "color" ? t("player.colourBands") : t("player.bandN", { band: frame.detector ?? "?" });
  const exportTitle = `${title || label || t("player.untitled")} · SPHEREx ${bandName}${view === "changes" ? ` · ${t("view.changes")}` : ""}`;

  return (
    <section className="frame-player" ref={rootRef}>
      <div className="view-switch" role="radiogroup" aria-label={t("player.whatToShow")}>
        {VIEWS.map((v) => {
          const off = v === "changes" && !changesAvailable.ok;
          const tooFew = v === "compare" && frames.length < 2;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              disabled={off || tooFew}
              title={off ? t("player.changesNeedFixed") : undefined}
              onClick={() => {
                setPlaying(false);
                setView(v);
              }}
            >
              {t(`view.${v}`)}
            </button>
          );
        })}
      </div>
      {!changesAvailable.ok && <p className="muted small">{t("player.changesNeedFixed")}</p>}

      <div className="frame-view">
        {view === "changes" && reference.status === "loading" && (
          <div className="frame-skeleton">
            <SearchProgress
              label={t("player.refLabel")}
              expectedSeconds={sizeDeg >= 1 ? 40 : 20}
              typical={t("player.refTypical")}
              slowNote={t("player.refSlow")}
              verySlowNote={t("player.refVerySlow")}
            />
          </div>
        )}
        {view === "changes" && reference.status === "error" && (
          <div className="frame-error" role="alert">
            <p>{reference.error}</p>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setReference({ status: "idle" })}>
              {t("common.tryAgain")}
            </button>
          </div>
        )}
        {view !== "changes" && !ready && (
          <div className="frame-skeleton">
            <SearchProgress
              label={t("player.preparing")}
              expectedSeconds={sizeDeg >= 1 ? 12 : 6}
              typical={sizeDeg >= 1 ? t("player.preparingTypicalBig") : t("player.preparingTypical")}
              slowNote={t("player.preparingSlow")}
              verySlowNote={t("player.preparingVerySlow")}
            />
          </div>
        )}
        {ready && status === "error" && (
          <div className="frame-error" role="alert">
            {view === "changes" ? t("player.diffFailed") : t("player.cutoutFailed")}
          </div>
        )}
        {ready && status !== "error" && urls && (
          <div
            className={`frame-image${smooth ? " is-smooth" : ""}${flagging && view !== "compare" ? " is-flagging" : ""}`}
            onClick={onPictureClick}
          >
            {showUnder && <img className="frame-under" src={under} alt="" aria-hidden="true" />}
            <img
              key={currentUrl}
              className={status === "loaded" ? "is-loaded" : "is-loading"}
              src={currentUrl}
              onLoad={() => markStatus(currentUrl, "loaded")}
              onError={() => markStatus(currentUrl, "error")}
              alt={altText}
            />
            {view === "compare" && cmpFrame && (
              <>
                <img
                  className="frame-compare is-loaded"
                  src={pictureUrls[cmpIndex]}
                  alt={t("player.altCompare", { date: shortDate.format(new Date(cmpFrame.time_start)) })}
                  style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                />
                <span className="compare-divider" style={{ left: `${split}%` }} aria-hidden="true" />
                <span className="compare-tag compare-left overlay-chip">{shortDate.format(new Date(cmpFrame.time_start))}</span>
                <span className="compare-tag compare-right overlay-chip">{shortDate.format(new Date(frame.time_start))}</span>
                <input
                  className="compare-range"
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  onChange={(e) => setSplit(Number(e.target.value))}
                  aria-label={t("player.compareDivider")}
                />
              </>
            )}
            {status === "loaded" && view !== "compare" && (
              <FrameAnnotations
                center={center}
                marker={marker}
                known={showKnown ? frameKnown : null}
                changes={frameChanges}
                showAllSpots={showAllSpots}
                marks={marks}
                currentKey={key}
                onSpotClick={flagging ? (spot) => markAt(frame, { ra: spot.ra, dec: spot.dec }) : undefined}
              />
            )}
            {status === "loaded" && view === "compare" && marker && (
              <svg className="frame-marker" viewBox="0 0 100 100" aria-hidden="true">
                <circle className="ring" cx={marker.x * 100} cy={marker.y * 100} r="7" />
              </svg>
            )}
            <FrameOverlay sizeDeg={sizeDeg} />
            {status === undefined && (
              <span className="frame-loading" aria-live="polite">
                {t("player.loading")}
              </span>
            )}
          </div>
        )}
      </div>
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement} {changeSummary}
      </p>
      {scale.status === "failed" && view === "picture" && <p className="muted small">{t("player.scaleFailed")}</p>}
      <TimeSlider
        frames={frames}
        index={index}
        onChange={(i) => {
          setPlaying(false);
          setIndex(i);
        }}
      />
      <div className="player-controls">
        <button type="button" className="btn btn-icon" onClick={() => step(-1)} disabled={frames.length < 2} aria-label={t("player.prev")} title={t("player.prevKey")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <button
          type="button"
          className="btn btn-primary btn-play"
          onClick={() => setPlaying((p) => !p)}
          disabled={frames.length < 2 || !ready || view === "compare"}
          title={t("player.playKey")}
        >
          {playing ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>
          )}
          {playing ? t("player.pause") : t("player.play")}
        </button>
        <button type="button" className="btn btn-icon" onClick={() => step(1)} disabled={frames.length < 2} aria-label={t("player.next")} title={t("player.nextKey")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <div className="speed" role="radiogroup" aria-label={t("player.speed")}>
          {SPEEDS.map(([ms, name]) => (
            <button key={ms} type="button" role="radio" aria-checked={intervalMs === ms} onClick={() => setIntervalMs(ms)}>
              {t(`player.speed.${name}`)}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small keyboard-hint">{t("player.keyboardHint")}</p>

      {view === "compare" && (
        <label className="field compare-pick">
          <span className="field-label">{t("player.compareWith")}</span>
          <select value={cmpIndex} onChange={(e) => setCompareIndex(Number(e.target.value))}>
            {frames.map((f, i) => (
              <option key={frameKey(f)} value={i}>
                {t("player.compareOption", { i: i + 1, date: shortDate.format(new Date(f.time_start)) })}
                {i === index ? ` ${t("player.compareOnScreen")}` : ""}
              </option>
            ))}
          </select>
          <span className="muted small">{t("player.compareHint")}</span>
        </label>
      )}

      <div className="view-options">
        <div className="speed" role="radiogroup" aria-label={t("player.pixels")}>
          <button type="button" role="radio" aria-checked={!smooth} onClick={() => setSmooth(false)}>
            {t("player.sharp")}
          </button>
          <button type="button" role="radio" aria-checked={smooth} onClick={() => setSmooth(true)} title={t("player.smoothTitle")}>
            {t("player.smoothed")}
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={showKnown} onChange={(e) => setShowKnown(e.target.checked)} />
          <span>{t("player.labelKnown")}</span>
        </label>
        {smooth && <span className="muted small">{t("player.smoothNote")}</span>}
      </div>

      <ShareBar
        exportFrames={exportFrames}
        title={exportTitle}
        label={label || title}
        band={renderer.key === "color" ? "color" : frame.detector}
        sizeDeg={sizeDeg}
        delayMs={intervalMs}
        smooth={smooth}
        disabled={!ready || !urls || frames.length < 2}
      />

      {view === "changes" && (
        <ChangesPanel
          reference={reference}
          changes={frameChanges}
          band={frame.detector}
          showAll={showAllSpots}
          onShowAll={setShowAllSpots}
          onMark={
            flagContext
              ? (spot) => {
                  setFlagging(true);
                  markAt(frame, { ra: spot.ra, dec: spot.dec });
                }
              : undefined
          }
        />
      )}

      <SpectralReadout kind={renderer.key} band={frame.detector} info={infos[index]} />
      {showKnown && <KnownObjectsPanel known={frameKnown} />}

      {flagContext && (
        <FlagPanel
          flagging={flagging}
          onFlagging={(on) => {
            setFlagging(on);
            if (on) setPlaying(false);
          }}
          marks={marks}
          onMarks={setMarks}
          frames={frames}
          currentKey={key}
          onGoTo={(i) => {
            setPlaying(false);
            setIndex(i);
          }}
          onNext={() => step(1)}
          onMarkTarget={
            flagContext.mode === "object" && targetFor ? () => markAt(frame, targetFor(frame)) : undefined
          }
          context={{
            ...flagContext,
            band: frame.detector ?? null,
            centerRa: center.ra,
            centerDec: center.dec,
          }}
        />
      )}

      <LightCurve
        frames={frames}
        index={index}
        centerFor={centerFor}
        targetFor={targetFor ?? ((f) => centerFor(f))}
        band={frame.detector}
        subject={subject}
        defaultOpen={lightCurveOpen}
        onSelect={(i) => {
          setPlaying(false);
          setIndex(i);
        }}
      />
      {spectrum && <Spectrum {...spectrum} anchorMjd={frame.mjd_start} />}
      {details && details(frame, index)}
    </section>
  );
}

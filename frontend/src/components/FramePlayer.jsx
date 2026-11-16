import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import SkyCanvas from "./SkyCanvas.jsx";
import Timeline from "./Timeline.jsx";
import FrameOverlay from "./FrameOverlay.jsx";
import FrameAnnotations from "./FrameAnnotations.jsx";
import SpectralReadout from "./SpectralReadout.jsx";
import SearchProgress from "./SearchProgress.jsx";
import ChangesPanel from "./ChangesPanel.jsx";
import KnownObjectsPanel from "./KnownObjectsPanel.jsx";
import MoversPanel from "./MoversPanel.jsx";
import FlagPanel from "./FlagPanel.jsx";
import LightCurve from "./LightCurve.jsx";
import Spectrum from "./Spectrum.jsx";
import ShareBar from "./ShareBar.jsx";
import InfoTip from "./InfoTip.jsx";
import { greyRenderer } from "../lib/renderers.js";
import { DEFAULT_FIELD_DEG, diffUrl, fetchChanges, fetchKnown, fetchReference } from "../api/client.js";
import * as frameCache from "../lib/frameCache.js";
import { COLORMAPS, colormapGradient, isColormap } from "../lib/colormaps.js";
import { HOME } from "../lib/viewport.js";
import { pixelsAcross } from "../lib/scalebar.js";
import { addMark, frameKey, makeMark } from "../lib/flags.js";
import { projectToImage, unprojectFromImage } from "../lib/tracking.js";
import { collectMovers, describeShift, headingArrow, sampleIndexes } from "../lib/motion.js";
import { initialState, writeUrl } from "../lib/urlState.js";
import { useI18n } from "../i18n/I18n.jsx";
import { formatSpan } from "../i18n/core.js";

const VIEWS = ["picture", "changes", "compare"];
const SPEEDS = [
  [1500, "slow"],
  [700, "normal"],
  [300, "fast"],
];
// Blink speeds stay at or under 2.5 changes a second (photosensitivity guidance is 3 flashes).
const BLINK_SPEEDS = [
  [1000, "slow"],
  [600, "normal"],
  [400, "fast"],
];
// Sequences up to this long are fetched whole in the background; longer ones a window around
// the frame on screen.
const FULL_PRELOAD = 120;
const PRELOAD_WINDOW = 24;
// Frames sampled for "Moving through this view" (known asteroids and comets along the sequence).
const MOVER_SAMPLES = 8;
const SETTLE_MS = 220;

// Keys typed into a text box, a menu or a slider are theirs, not ours.
function typingInto(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT") return !["checkbox", "button", "submit", "reset", "radio"].includes(el.type);
  return tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

const startingColormap = isColormap(initialState().cmap) ? initialState().cmap : "grey";
const startingAlign = initialState().align !== "0";

// The flipbook: one SPHEREx picture at a time, played as a time-lapse, with tools to compare.
//
// centerFor(frame) -> { ra, dec, size } where to center that frame's cutout, and how wide (degrees)
// targetFor(frame) -> { ra, dec }       what's being looked at in that frame (brightness is measured
//                                       there); defaults to the centre
// markerFor(frame) -> { x, y }|null     where to draw a ring, as fractions of the image (0.5 = middle)
// alignable                             every frame shows the same patch of sky, so frames can be
//                                       lined up with each other on the stars and known asteroids
//                                       tracked across them (spot mode, an object's fixed view)
// wanted                                the wavelength channel asked for (lib/channels.js), if any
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
// change you see between frames is in the sky, not in the display settings. Pictures are
// downloaded and decoded ahead of time (lib/frameCache.js) and drawn on a canvas
// (components/SkyCanvas.jsx), so stepping, scrubbing and playback don't wait on the network.
export default function FramePlayer({
  frames,
  centerFor,
  targetFor,
  markerFor,
  alignable = false,
  wanted = null,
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
  const owner = useRef(Symbol("player")).current;
  const [index, setIndex] = useState(0);
  const [settled, setSettled] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(700);
  const [scale, setScale] = useState({ status: "loading", settings: null });
  const cacheVersion = useSyncExternalStore(frameCache.subscribe, frameCache.getVersion, frameCache.getVersion);
  const centerRef = useRef(centerFor);
  centerRef.current = centerFor;
  const targetRef = useRef(targetFor);
  targetRef.current = targetFor;
  const rendererRef = useRef(renderer);
  rendererRef.current = renderer;
  // Crisp true pixels (default) or smoothed for display. Smoothing hides SPHEREx's real
  // resolution, so it's opt-in and labelled as display only.
  const [smooth, setSmooth] = useState(false);
  const [colormap, setColormap] = useState(startingColormap);
  const [align, setAlign] = useState(startingAlign);
  const [zoom, setZoom] = useState(HOME);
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
  const [showMotion, setShowMotion] = useState(true);
  const [showAllSpots, setShowAllSpots] = useState(false);
  const [compareIndex, setCompareIndex] = useState(null);
  const [compareMode, setCompareMode] = useState("blink");
  const [blinking, setBlinking] = useState(true);
  const [blinkMs, setBlinkMs] = useState(600);
  const [blinkOther, setBlinkOther] = useState(false);
  const [split, setSplit] = useState(50);
  const [flagging, setFlagging] = useState(false);
  const [marks, setMarks] = useState([]);
  const [scan, setScan] = useState({ status: "idle" });
  const [highlight, setHighlight] = useState(null);

  // New frame list: go to the starting frame, then measure the shared scale.
  const startIndex = useMemo(() => {
    const byKey = initialFrameKey ? frames.findIndex((f) => frameKey(f) === initialFrameKey) : -1;
    return byKey >= 0 ? byKey : Math.min(Math.max(initialIndex, 0), Math.max(frames.length - 1, 0));
    // The key only matters for the first frame list it's given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, initialIndex]);

  useEffect(() => {
    setIndex(startIndex);
    setSettled(startIndex);
    setPlaying(false);
    setInfos({});
    setKnown({});
    setChanges({});
    setReference({ status: "idle" });
    setCompareIndex(null);
    setMarks([]);
    setFlagging(false);
    setZoom(HOME);
    setScan({ status: "idle" });
    setHighlight(null);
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

  // The frame "settles" once you stop on it for a moment; slower lookups (wavelength, known
  // objects) wait for that, so scrubbing quickly through a sequence doesn't fire a request per frame.
  useEffect(() => {
    if (index === settled) return undefined;
    const id = setTimeout(() => setSettled(index), SETTLE_MS);
    return () => clearTimeout(id);
  }, [index, settled]);

  // Tell the parent which frame is showing (the sky map and the fixed-sky view use it).
  const onIndexRef = useRef(onIndexChange);
  onIndexRef.current = onIndexChange;
  useEffect(() => {
    if (frames[index]) onIndexRef.current?.(frames[index], index);
  }, [frames, index]);

  const aligned = alignable && align && scale.status === "ready";
  const pictureUrls = useMemo(
    () => frames.map((frame) => renderer.url(frame, centerRef.current(frame), scale.settings, { align: aligned })),
    [frames, renderer, scale.settings, aligned],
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

  const cmpIndex = compareIndex ?? (index === 0 ? frames.length - 1 : 0);

  // Download the sequence in the background, nearest frames first (lib/frameCache.js).
  useEffect(() => {
    if (!ready || !urls) return;
    const fit = frameCache.framesThatFit(pixelsAcross(centerRef.current(frames[0])?.size ?? DEFAULT_FIELD_DEG));
    const limit = Math.min(fit, frames.length <= FULL_PRELOAD ? frames.length : PRELOAD_WINDOW);
    frameCache.want(owner, urls, index, limit);
    if (view === "compare" && pictureUrls[cmpIndex]) frameCache.load(pictureUrls[cmpIndex]);
  }, [owner, urls, index, ready, frames.length, view, pictureUrls, cmpIndex]);
  useEffect(() => () => frameCache.release(owner), [owner]);

  const statuses = useMemo(
    () => (urls && ready ? urls.map((u) => frameCache.statusOf(u)) : []),
    // cacheVersion: re-read when pictures finish downloading
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [urls, ready, cacheVersion],
  );

  const currentUrl = urls?.[index];
  const status = currentUrl ? frameCache.statusOf(currentUrl) : undefined;
  const loadedNow = status === "ready";
  const key = frames[index] ? frameKey(frames[index]) : null;
  const settledLoaded = settled === index && loadedNow;

  // Once a frame's picture has loaded (so its cutout is in the server cache), ask what it measured.
  // Not while playing: the readout only matters when you stop on a frame.
  useEffect(() => {
    if (!settledLoaded || playing || infos[index] || !frames[index]) return undefined;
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
  }, [index, settledLoaded, playing, frames]);

  // Known objects (and, in "What changed", the leftover spots) for the frame on screen.
  useEffect(() => {
    if (!settledLoaded || playing || !key) return undefined;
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
  }, [settledLoaded, playing, key, view, reference, showKnown, frames, index]);

  // "Moving through this view": for a fixed patch of sky, look up the known asteroids and comets
  // in a handful of frames spread through the sequence, one at a time in the background, and join
  // them up into tracks. Starts by itself once the first picture is on screen.
  const knownRef = useRef(known);
  knownRef.current = known;
  const [scanArmed, setScanArmed] = useState(false);
  useEffect(() => setScanArmed(false), [frames]);
  useEffect(() => {
    if (loadedNow && !scanArmed) setScanArmed(true);
  }, [loadedNow, scanArmed]);
  useEffect(() => {
    if (!alignable || !showKnown || !scanArmed || frames.length < 2) return undefined;
    const controller = new AbortController();
    const picks = sampleIndexes(frames.length, MOVER_SAMPLES);
    setScan({ status: "scanning", done: 0, total: picks.length });
    (async () => {
      let done = 0;
      for (const i of picks) {
        if (controller.signal.aborted) return;
        const f = frames[i];
        const k = frameKey(f);
        if (knownRef.current[k]?.status !== "ready") {
          try {
            const data = await fetchKnown(f, centerRef.current(f), { signal: controller.signal });
            setKnown((s) => (s[k]?.status === "ready" ? s : { ...s, [k]: { status: "ready", objects: data.objects } }));
          } catch (err) {
            if (err.name === "AbortError") return;
          }
        }
        done += 1;
        setScan({ status: "scanning", done, total: picks.length });
      }
      setScan({ status: "done", done, total: picks.length });
    })();
    return () => {
      controller.abort();
      setScan((s) => (s.status === "done" ? s : { status: "idle" }));
    };
  }, [alignable, showKnown, scanArmed, frames]);

  const movers = useMemo(() => {
    if (!alignable) return [];
    const byIndex = {};
    frames.forEach((f, i) => {
      const k = known[frameKey(f)];
      if (k?.status === "ready") byIndex[i] = k.objects;
    });
    return collectMovers(byIndex);
  }, [alignable, frames, known]);

  // Playback: move to the next frame that has loaded, skipping frames that failed.
  useEffect(() => {
    if (!playing || frames.length < 2 || !urls) return undefined;
    const id = setInterval(() => {
      setIndex((current) => {
        for (let step = 1; step < frames.length; step += 1) {
          const i = (current + step) % frames.length;
          const s = frameCache.statusOf(urls[i]);
          if (s === "error") continue;
          return s === "ready" ? i : current; // not loaded yet: wait a tick
        }
        return current;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, intervalMs, frames.length, urls]);

  // Blink comparator: flip between the two chosen frames on its own.
  const blinkActive = view === "compare" && compareMode === "blink" && blinking && frames.length > 1;
  useEffect(() => {
    if (!blinkActive) {
      setBlinkOther(false);
      return undefined;
    }
    const id = setInterval(() => setBlinkOther((b) => !b), blinkMs);
    return () => clearInterval(id);
  }, [blinkActive, blinkMs]);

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

  // Keep the frame, view and display choices in the address bar, so "Copy link" opens exactly this.
  useEffect(() => {
    if (!active || !frames[index]) return;
    writeUrl({ frame: frames[index].obs_id ?? null, view: view === "picture" ? null : view });
  }, [active, frames, index, view]);
  useEffect(() => {
    if (!active) return;
    writeUrl({ cmap: colormap === "grey" ? null : colormap, align: align ? null : "0" });
  }, [active, colormap, align]);

  // Keyboard: left/right arrows step, space plays or pauses (or pauses the blink). Only for the
  // player on screen, and not while typing or when a button has focus (space presses that button).
  const keyState = useRef({});
  keyState.current = { frames, ready, view, compareMode };
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typingInto(e.target)) return;
      if (!rootRef.current || rootRef.current.offsetParent === null) return; // hidden
      if (document.querySelector("[data-modal-open]")) return;
      const { frames: list, ready: ok, view: v, compareMode: cm } = keyState.current;
      if (list.length < 2) return;
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !e.shiftKey) {
        e.preventDefault();
        setPlaying(false);
        const delta = e.key === "ArrowRight" ? 1 : -1;
        setIndex((i) => (i + delta + list.length) % list.length);
      } else if ((e.key === " " || e.key === "k") && !["BUTTON", "SUMMARY", "INPUT", "A"].includes(e.target.tagName)) {
        if (!ok) return;
        e.preventDefault();
        if (v === "compare") {
          if (cm === "blink") setBlinking((b) => !b);
        } else setPlaying((p) => !p);
      } else if (e.key === "b" && ok) {
        e.preventDefault();
        setPlaying(false);
        setView("compare");
        setCompareMode("blink");
        setBlinking(true);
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

  const markAt = useCallback((f, point) => setMarks((m) => addMark(m, makeMark(f, point))), []);

  if (!frames.length) return null;
  const frame = frames[Math.min(index, frames.length - 1)];
  const center = centerFor(frame);
  const marker = markerFor ? markerFor(frame) : null;
  const sizeDeg = center?.size ?? DEFAULT_FIELD_DEG;
  const shortDate = dateFmt({ year: "numeric", month: "short", day: "numeric" });
  const timeFmt = dateFmt({ month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const cmpFrame = frames[cmpIndex];
  const greyPicture = renderer.key !== "color" && view !== "changes";
  const shownColormap = greyPicture ? colormap : "grey";

  // The blink shows the other frame half the time; everything drawn on top follows it.
  const showingOther = view === "compare" && compareMode === "blink" && blinkOther && cmpFrame;
  const shownFrame = showingOther ? cmpFrame : frame;
  const shownUrl = view === "compare" ? (showingOther ? pictureUrls[cmpIndex] : pictureUrls[index]) : currentUrl;
  const shownCenter = centerFor(shownFrame);
  const shownMarker = markerFor ? markerFor(shownFrame) : null;
  const shownKey = frameKey(shownFrame);

  const frameChanges = view === "changes" ? changes[key] : null;
  const frameKnown =
    view === "changes"
      ? frameChanges?.status === "ready"
        ? { status: "ready", objects: frameChanges.data.known }
        : frameChanges
      : known[shownKey];

  const step = (delta) => {
    setPlaying(false);
    setIndex((i) => (i + delta + frames.length) % frames.length);
  };
  const goTo = (i) => {
    setPlaying(false);
    setIndex(i);
  };

  const onPictureClick = (p) => {
    if (!flagging || view === "compare") return;
    markAt(frame, unprojectFromImage(p.x, p.y, center.ra, center.dec, sizeDeg));
  };

  const dateText = (f) => (f.time_start ? shortDate.format(new Date(f.time_start)) : t("player.dateUnknown"));
  const altText =
    view === "changes"
      ? t("player.altChanges", { band: frame.detector ?? "?", date: dateText(frame) })
      : renderer.key === "color"
        ? t("player.altColor", { date: dateText(shownFrame) })
        : t("player.altGrey", { band: shownFrame.detector ?? "?", date: dateText(shownFrame) });

  // Motion drawn on the picture: the followed object's path across the patch (fixed views) or its
  // heading (follow view), and known asteroids' tracks through the sequence.
  const motion = (() => {
    if (!showMotion || view === "changes") return { arrows: [], tracks: [] };
    const arrows = [];
    const tracks = [];
    const i = view === "compare" && showingOther ? cmpIndex : index;
    if (markerFor && targetFor) {
      if (alignable) {
        const pts = frames.map((f) => {
          const p = targetFor(f);
          return p ? projectToImage(p.ra, p.dec, shownCenter.ra, shownCenter.dec, shownCenter.size ?? sizeDeg) : null;
        });
        tracks.push({ id: "target", cls: "track-target", points: pts.filter(Boolean), here: pts[i] });
        const next = pts[i + 1];
        if (pts[i] && next && Math.hypot(next.x - pts[i].x, next.y - pts[i].y) > 0.004) {
          arrows.push({ id: "target-next", cls: "arrow-target", x1: pts[i].x, y1: pts[i].y, x2: next.x, y2: next.y });
        }
      } else if (shownMarker && frames[i + 1]) {
        const a = headingArrow(targetFor(frames[i]), targetFor(frames[i + 1]), shownMarker.x, shownMarker.y);
        if (a) arrows.push({ id: "target-heading", cls: "arrow-target", ...a });
      }
    }
    if (alignable && showKnown) {
      for (const m of movers) {
        if (m.points.length < 2) continue;
        const pts = m.points
          .map((p) => projectToImage(p.ra, p.dec, shownCenter.ra, shownCenter.dec, shownCenter.size ?? sizeDeg))
          .filter(Boolean);
        tracks.push({ id: m.name, cls: `track-known${m.likely_visible ? " is-bright" : ""}${highlight === m.name ? " is-highlight" : ""}`, points: pts });
      }
    }
    return { arrows, tracks };
  })();

  // The readout under the picture: how far this frame was nudged to line up (grey pictures
  // report it in a header of the picture itself, so it costs nothing extra).
  const alignNote = (() => {
    if (!aligned || view === "changes" || renderer.key === "color" || !loadedNow) return null;
    if (scale.settings?.ref === frame.access_url) return t("align.isReference");
    const raw = frameCache.get(currentUrl)?.headers?.shift;
    if (!raw) return null;
    const [dx, dy, applied] = raw.split(",").map(Number);
    const px = Math.hypot(dx, dy);
    if (!applied) return px === 0 ? t("align.couldnt") : t("align.already");
    return t("align.nudged", { px: px.toFixed(2), arcsec: (px * 6.15).toFixed(1) });
  })();

  // For "Download animation": the frames of the current view, with the ring and marks drawn in.
  const exportFrames = () => {
    const list = view === "changes" ? diffUrls : pictureUrls;
    const stamp = dateFmt({ year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return frames.map((f, i) => {
      const c = centerRef.current(f);
      const k = frameKey(f);
      return {
        url: list?.[i],
        colormap: shownColormap,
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

  const showPicture = ready && urls && status !== "error";
  const stillLoading = ready && urls && frameCache.statusOf(shownUrl) !== "ready" && status !== "error";

  return (
    <section className="frame-player" ref={rootRef}>
      <div className="view-switch-row">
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
                title={off ? t("player.changesNeedFixed") : t(`view.${v}.tip`)}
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
        <InfoTip label={t("view.infoLabel")} align="end">
          <strong>{t("view.picture")}</strong> — {t("view.picture.tip")}
          <br />
          <strong>{t("view.changes")}</strong> — {t("view.changes.tip")}
          <br />
          <strong>{t("view.compare")}</strong> — {t("view.compare.tip")}
        </InfoTip>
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
        {showPicture && (
          <SkyCanvas
            url={shownUrl}
            colormap={shownColormap}
            smooth={smooth}
            compareUrl={view === "compare" && compareMode === "swipe" ? pictureUrls[cmpIndex] : null}
            split={split}
            view={zoom}
            onView={setZoom}
            alt={altText}
            clickable={flagging && view !== "compare"}
            onPictureClick={onPictureClick}
            overlay={(z) =>
              view !== "compare" || compareMode === "blink" ? (
                <FrameAnnotations
                  center={shownCenter}
                  marker={shownMarker}
                  known={showKnown ? frameKnown : null}
                  changes={frameChanges}
                  showAllSpots={showAllSpots}
                  marks={view === "compare" ? [] : marks}
                  currentKey={key}
                  zoom={z}
                  sizeDeg={sizeDeg}
                  showMotion={showMotion}
                  arrows={motion.arrows}
                  tracks={motion.tracks}
                  onSpotClick={flagging ? (spot) => markAt(frame, { ra: spot.ra, dec: spot.dec }) : undefined}
                />
              ) : (
                marker && (
                  <svg className="frame-marker" viewBox="0 0 100 100" aria-hidden="true" style={{ "--k": 1 / z }}>
                    <circle className="ring" cx={marker.x * 100} cy={marker.y * 100} r={7 * z ** -0.8} />
                  </svg>
                )
              )
            }
            hud={(visible) => <FrameOverlay sizeDeg={sizeDeg * visible} />}
          >
            {view === "compare" && compareMode === "swipe" && cmpFrame && (
              <>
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
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label={t("player.compareDivider")}
                />
              </>
            )}
            {view === "compare" && compareMode === "blink" && cmpFrame && (
              <span className={`blink-tag overlay-chip${showingOther ? " is-other" : ""}`} aria-hidden="true">
                {showingOther ? "B" : "A"} · {cmpFrame && timeFmt.format(new Date(shownFrame.time_start))}
              </span>
            )}
            {stillLoading && (
              <span className="frame-loading" aria-live="polite">
                {t("player.loading")}
              </span>
            )}
          </SkyCanvas>
        )}
      </div>
      <p className="visually-hidden" id="viewer-help">
        {t("viewer.help")}
      </p>
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement} {changeSummary}
      </p>
      {scale.status === "failed" && view === "picture" && <p className="muted small">{t("player.scaleFailed")}</p>}

      <Timeline
        frames={frames}
        index={index}
        statuses={statuses}
        onChange={goTo}
        extra={
          wanted && frame.gap_pct != null
            ? t("wl.frameGap", { pct: (frame.gap_pct >= 0 ? "+" : "") + frame.gap_pct.toFixed(1) })
            : null
        }
      />
      {view !== "compare" ? (
        <div className="player-controls">
          <button type="button" className="btn btn-icon" onClick={() => step(-1)} disabled={frames.length < 2} aria-label={t("player.prev")} title={t("player.prevKey")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-play"
            onClick={() => setPlaying((p) => !p)}
            disabled={frames.length < 2 || !ready}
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
      ) : (
        <div className="compare-controls">
          <div className="speed compare-mode" role="radiogroup" aria-label={t("compare.how")}>
            {["blink", "swipe"].map((m) => (
              <button key={m} type="button" role="radio" aria-checked={compareMode === m} onClick={() => setCompareMode(m)}>
                {t(`compare.${m}`)}
              </button>
            ))}
          </div>
          {compareMode === "blink" && (
            <>
              <button type="button" className="btn btn-primary btn-small" onClick={() => setBlinking((b) => !b)} title={t("compare.blinkKey")}>
                {blinking ? t("compare.pauseBlink") : t("compare.startBlink")}
              </button>
              <div className="speed" role="radiogroup" aria-label={t("compare.blinkSpeed")}>
                {BLINK_SPEEDS.map(([ms, name]) => (
                  <button key={ms} type="button" role="radio" aria-checked={blinkMs === ms} onClick={() => setBlinkMs(ms)}>
                    {t(`player.speed.${name}`)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <p className="muted small keyboard-hint">{t(view === "compare" ? "player.keyboardHintCompare" : "player.keyboardHint")}</p>

      {view === "compare" && (
        <label className="field compare-pick">
          <span className="field-label">{compareMode === "blink" ? t("compare.blinkWith") : t("player.compareWith")}</span>
          <select value={cmpIndex} onChange={(e) => setCompareIndex(Number(e.target.value))}>
            {frames.map((f, i) => (
              <option key={frameKey(f)} value={i}>
                {t("player.compareOption", { i: i + 1, date: shortDate.format(new Date(f.time_start)) })}
                {i === index ? ` ${t("player.compareOnScreen")}` : ""}
              </option>
            ))}
          </select>
          <span className="muted small">{compareMode === "blink" ? t("compare.blinkHint") : t("player.compareHint")}</span>
        </label>
      )}

      <div className="view-options">
        {greyPicture && (
          <div className="option-group">
            <div className="speed" role="radiogroup" aria-label={t("cmap.label")}>
              {COLORMAPS.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={colormap === m} onClick={() => setColormap(m)}>
                  <span className="cmap-swatch" style={{ background: colormapGradient(m) }} aria-hidden="true" />
                  {t(`cmap.${m}`)}
                </button>
              ))}
            </div>
            <InfoTip label={t("cmap.infoLabel")}>{t("cmap.info")}</InfoTip>
          </div>
        )}
        <div className="speed" role="radiogroup" aria-label={t("player.pixels")}>
          <button type="button" role="radio" aria-checked={!smooth} onClick={() => setSmooth(false)}>
            {t("player.sharp")}
          </button>
          <button type="button" role="radio" aria-checked={smooth} onClick={() => setSmooth(true)} title={t("player.smoothTitle")}>
            {t("player.smoothed")}
          </button>
        </div>
        {alignable && view !== "changes" && (
          <span className="option-group">
            <label className="check">
              <input type="checkbox" checked={align} onChange={(e) => setAlign(e.target.checked)} />
              <span>{t("align.label")}</span>
            </label>
            <InfoTip label={t("align.infoLabel")}>{t("align.info")}</InfoTip>
          </span>
        )}
        <label className="check">
          <input type="checkbox" checked={showKnown} onChange={(e) => setShowKnown(e.target.checked)} />
          <span>{t("player.labelKnown")}</span>
        </label>
        {(markerFor || alignable) && (
          <label className="check">
            <input type="checkbox" checked={showMotion} onChange={(e) => setShowMotion(e.target.checked)} />
            <span>{t("motion.label")}</span>
          </label>
        )}
        {smooth && <span className="muted small">{t("player.smoothNote")}</span>}
      </div>
      {alignNote && <p className="muted small align-note">{alignNote}</p>}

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

      <SpectralReadout kind={renderer.key} band={frame.detector} info={infos[index]} wanted={wanted} frame={frame} />
      {alignable && showKnown && view !== "changes" && (
        <MoversPanel
          scan={scan}
          movers={movers}
          frames={frames}
          highlight={highlight}
          onHighlight={setHighlight}
          onGoTo={goTo}
          onSwitchToChanges={changesAvailable.ok ? () => setView("changes") : undefined}
        />
      )}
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
          onGoTo={goTo}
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
        onSelect={goTo}
      />
      {spectrum && <Spectrum {...spectrum} anchorMjd={frame.mjd_start} />}
      {details && details(frame, index)}
    </section>
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import * as frameCache from "../lib/frameCache.js";
import { HOME, MAX_ZOOM, clampView, panBy, toPicture, zoomAt, zoomLabel } from "../lib/viewport.js";
import { useI18n } from "../i18n/I18n.jsx";

// The picture viewer: draws decoded frames (lib/frameCache.js) onto a canvas, with zoom and pan.
//
// Frames are drawn only once they are decoded, so the previous one stays on screen until the next
// is ready: stepping or scrubbing never flashes to black. Zoom and pan live in a CSS transform
// (GPU-composited), so dragging and pinching stay smooth however big the picture is.
//
//   url, colormap, smooth  what to draw, in which colour map, with sharp or smoothed pixels
//   compareUrl, split      "Compare two" swipe: the other picture, shown left of `split` (% of the viewer)
//   view, onView           zoom state { z, x, y } (owned by the player, so it survives frame changes)
//   alt                    what a screen reader hears for the picture
//   onPictureClick(p)      a click (not a drag) at picture fraction p = { x, y }
//   overlay(zoom)          drawn over the picture, in picture coordinates (0-100 SVG), moves with it
//   hud(visibleFraction)   drawn over the viewer (scale bar, compass), told how much of the picture shows
//   children               anything else over the viewer (compare slider, error messages)
export default function SkyCanvas({
  url,
  colormap = "grey",
  smooth = false,
  compareUrl = null,
  split = 50,
  view = HOME,
  onView,
  alt,
  onPictureClick,
  clickable = false,
  overlay,
  hud,
  children,
}) {
  const { t } = useI18n();
  const boxRef = useRef(null);
  const mainRef = useRef(null);
  const cmpRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const version = useSyncExternalStore(frameCache.subscribe, frameCache.getVersion, frameCache.getVersion);
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = useCallback(
    (next) => {
      const { w, h } = sizeOf(boxRef.current);
      onView?.(clampView(typeof next === "function" ? next(viewRef.current) : next, w, h));
    },
    [onView],
  );

  // Draw the current picture (and the comparison one) whenever it, or its decoding, changes.
  useLayoutEffect(() => {
    draw(mainRef.current, url, colormap);
    if (compareUrl) draw(cmpRef.current, compareUrl, colormap);
  }, [url, compareUrl, colormap, version]);

  // Track the viewer's size (pan limits and the compare clip depend on it).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const update = () => setBox(sizeOf(el));
    update();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep the view valid if the viewer is resized.
  useEffect(() => {
    if (box.w && view.z > 1) {
      const fixed = clampView(view, box.w, box.h);
      if (fixed.x !== view.x || fixed.y !== view.y) onView?.(fixed);
    }
  }, [box, view, onView]);

  // Wheel: zoom with a pinch (trackpads send ctrl+wheel) or ctrl+scroll, or with plain scrolling
  // once zoomed in or focused. Otherwise scrolling the page over the picture still scrolls the page.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      const zoomed = viewRef.current.z > 1;
      if (!e.ctrlKey && !e.metaKey && !zoomed && document.activeElement !== el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // A mouse-wheel notch is ~100 (or 3 lines); a trackpad pinch sends many small steps. Cap
      // each step so one notch is a comfortable ~1.6x with Ctrl, ~1.2x when already zoomed.
      const delta = Math.max(-50, Math.min(50, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
      const factor = Math.exp(-delta * (e.ctrlKey || e.metaKey ? 0.01 : 0.004));
      setView((v) => zoomAt(v, factor, e.clientX - r.left, e.clientY - r.top, r.width, r.height));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setView]);

  // Pointers: drag to pan (when zoomed), pinch to zoom, click to pick a point.
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const el = boxRef.current;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture?.(e.pointerId);
    gesture.current = { moved: 0, startX: e.clientX, startY: e.clientY, pinch: pointers.current.size > 1 };
  };
  const onPointerMove = (e) => {
    const p = pointers.current.get(e.pointerId);
    if (!p || !gesture.current) return;
    const el = boxRef.current;
    const r = el.getBoundingClientRect();
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const before = Math.hypot(a.x - b.x, a.y - b.y);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a2, b2] = [...pointers.current.values()];
      const after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
      if (before > 0) {
        const mx = (a2.x + b2.x) / 2 - r.left;
        const my = (a2.y + b2.y) / 2 - r.top;
        setView((v) => zoomAt(v, after / before, mx, my, r.width, r.height));
      }
      gesture.current.pinch = true;
      gesture.current.moved += 10;
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current.moved += Math.abs(dx) + Math.abs(dy);
    if (viewRef.current.z > 1) setView((v) => panBy(v, dx, dy, r.width, r.height));
  };
  const onPointerUp = (e) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g || g.pinch || g.moved > 6 || !onPictureClick) return;
    const r = boxRef.current.getBoundingClientRect();
    const p = toPicture(viewRef.current, e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    if (p) onPictureClick(p);
  };
  const onDoubleClick = (e) => {
    if (clickable) return; // double clicks while marking are two marks
    const r = boxRef.current.getBoundingClientRect();
    const v = viewRef.current;
    setView(v.z >= MAX_ZOOM - 0.01 ? HOME : zoomAt(v, 2, e.clientX - r.left, e.clientY - r.top, r.width, r.height));
  };

  const zoomBy = (factor) => {
    const { w, h } = sizeOf(boxRef.current);
    setView((v) => zoomAt(v, factor, w / 2, h / 2, w, h));
  };
  const onKeyDown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const { w, h } = sizeOf(boxRef.current);
    if (e.key === "+" || e.key === "=") zoomBy(1.5);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.5);
    else if (e.key === "0") setView(HOME);
    else if (e.shiftKey && e.key.startsWith("Arrow") && viewRef.current.z > 1) {
      const step = 0.1 * w;
      const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      setView((v) => panBy(v, d[0], d[1], w, h));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const z = view.z;
  // In the swipe view the divider is in viewer space; turn it into a clip of the (zoomed) picture.
  let clip = null;
  if (compareUrl && box.w) {
    const edge = ((split / 100) * box.w - view.x) / (box.w * z);
    clip = `inset(0 ${Math.min(100, Math.max(0, 100 - edge * 100)).toFixed(3)}% 0 0)`;
  }

  return (
    <div
      ref={boxRef}
      className={`picture-viewer${smooth ? " is-smooth" : ""}${clickable ? " is-flagging" : ""}${z > 1 ? " is-zoomed" : ""}`}
      data-hint={clickable ? t("flag.clickHint") : undefined}
      tabIndex={0}
      role="group"
      aria-roledescription={t("viewer.roledescription")}
      aria-label={t("viewer.label", { zoom: zoomLabel(z) })}
      aria-describedby="viewer-help"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    >
      <div
        className="zoom-layer"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${z})`, "--zoom": z }}
      >
        <canvas ref={mainRef} className="sky-canvas" role="img" aria-label={alt} />
        {compareUrl && <canvas ref={cmpRef} className="sky-canvas sky-compare" aria-hidden="true" style={{ clipPath: clip ?? undefined }} />}
        {overlay?.(z)}
      </div>
      {hud?.(1 / z)}
      <div className="zoom-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="zoom-btn" onClick={() => zoomBy(1.5)} disabled={z >= MAX_ZOOM - 0.01} aria-label={t("viewer.zoomIn")} title={t("viewer.zoomInKey")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg>
        </button>
        <button type="button" className="zoom-btn" onClick={() => zoomBy(1 / 1.5)} disabled={z <= 1.001} aria-label={t("viewer.zoomOut")} title={t("viewer.zoomOutKey")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" /></svg>
        </button>
        {z > 1.001 && (
          <button type="button" className="zoom-btn zoom-reset" onClick={() => setView(HOME)} title={t("viewer.resetKey")}>
            {zoomLabel(z)} <span className="visually-hidden">{t("viewer.reset")}</span>
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function sizeOf(el) {
  if (!el) return { w: 0, h: 0 };
  return { w: el.clientWidth, h: el.clientHeight };
}

function draw(canvas, url, colormap) {
  if (!canvas || !url) return;
  const src = frameCache.inColormap(url, colormap);
  if (!src) return; // not decoded yet: keep what's on screen
  if (canvas.width !== src.width || canvas.height !== src.height) {
    canvas.width = src.width;
    canvas.height = src.height;
  }
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0);
  canvas.dataset.url = url;
}

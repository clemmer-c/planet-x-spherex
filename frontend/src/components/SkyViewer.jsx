import { useEffect, useRef, useState } from "react";
import { skyBox } from "../lib/tracking.js";
import { loadAladin } from "../lib/aladin.js";
import { useI18n } from "../i18n/I18n.jsx";

// Pan/zoom sky map using Aladin Lite v3 (loaded on demand by lib/aladin.js, then window.A).
//
// SPHEREx has no all-sky tile set (HiPS) of its own yet, so the background is another survey;
// SPHEREx's own images show up in the FramePlayer. The default is DSS colored, the same
// background IRSA's SPHEREx viewer uses, because the Milky Way's dust lanes and nebulae make it
// much easier to tell where you are than a plain star field.
//
// target     { ra, dec } to center on (spot mode)
// onPick     called with { ra, dec } when the map is clicked (spot mode only)
// overlay    { path: [{ra, dec}], current: {ra, dec} } for a moving object: draws its track and
//            where it is in the frame being shown, and keeps the map centered on it
// footprints [[[ra, dec], ...], ...] outlines of the SPHEREx images covering the target
// selection { ra, dec, sizeDeg } the patch of sky the images below show, drawn as a box
// markers   [{ ra, dec, label }] labelled points (a featured star's positions, a flag's marks)
//
// Aladin Lite API reference: https://aladin.cds.unistra.fr/AladinLite/doc/API/ (source and docs
// also at https://github.com/cds-astro/aladin-lite while CDS's site is degraded)

//
// Each survey is loaded from a fixed address (`url`) rather than by its ID, so Aladin doesn't
// pick a mirror on its own. Until November 2026 these were CDS's own tile servers
// (alasky.cds.unistra.fr). Since 9 November 2026 CDS has had a cybersecurity incident and those
// servers are offline (https://cds.unistra.fr lists mirrors), so the tiles now come from NASA/IPAC
// IRSA's copies of the same surveys, which send "Access-Control-Allow-Origin: *" (checked
// 16 November 2026). The Mellinger all-sky panorama ("Whole sky") has no mirror, so it's left out
// until CDS is back: put { id: "P/Mellinger/color", url: "https://alasky.cds.unistra.fr/MellingerRGB/",
// key: "mellinger", label: "Whole sky", credit: "Mellinger all-sky panorama" } back at the end then.
export const SURVEYS = [
  {
    id: "P/DSS2/color",
    url: "https://irsa.ipac.caltech.edu/data/hips/CDS/DSS2/color/",
    key: "dss",
    label: "DSS colored",
    credit: "DSS2 colour (visible light)",
  },
  {
    id: "P/2MASS/color",
    url: "https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color/",
    key: "2mass",
    label: "2MASS infrared",
    credit: "2MASS (near-infrared, like SPHEREx)",
  },
  {
    id: "P/allWISE/color",
    url: "https://irsa.ipac.caltech.edu/data/hips/CDS/AllWISE/RGB-W4-W2-W1/",
    key: "wise",
    label: "WISE infrared",
    credit: "AllWISE (mid-infrared)",
  },
];

const surveyUrl = (id) => SURVEYS.find((s) => s.id === id)?.url ?? id;

// A click that drags the map further than this many pixels is a pan, not a pick.
const DRAG_SLOP_PX = 6;

const DEFAULT_FOV_DEG = 1.5;

export default function SkyViewer({
  target,
  onPick,
  onReady,
  overlay,
  footprints,
  selection,
  markers,
  hint,
  expanded = false,
  onToggleExpand,
}) {
  const { t, pick } = useI18n();
  const containerRef = useRef(null);
  const aladinRef = useRef(null);
  const trackLayerRef = useRef(null);
  const coverageLayerRef = useRef(null);
  const selectionLayerRef = useRef(null);
  const markerLayerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [survey, setSurvey] = useState(SURVEYS[0].id);
  const [showCoverage, setShowCoverage] = useState(true);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // Set while the pointer is being dragged across the map, so the click that ends a pan
  // doesn't also move the selected spot.
  const draggedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadAladin()
      .catch((err) => {
        console.error("The sky map couldn't load (Aladin Lite):", err);
        return null;
      })
      .then((A) => {
        if (!A || cancelled || aladinRef.current) return;
        const aladin = A.aladin(containerRef.current, {
          survey: SURVEYS[0].url,
          fov: DEFAULT_FOV_DEG,
          // M42 by coordinates, not by name: a name is looked up asynchronously and, arriving late,
          // would pull the map away from a comet opened from a shared link.
          target: target ? `${target.ra} ${target.dec}` : "83.82208 -5.39111",
          showCooGrid: false,
        });
        aladin.on("click", (e) => {
          if (draggedRef.current) return; // that click was the end of a pan
          if (e && Number.isFinite(e.ra) && Number.isFinite(e.dec)) onPickRef.current?.({ ra: e.ra, dec: e.dec });
        });
        // Coverage first so the object track draws on top of it.
        coverageLayerRef.current = A.graphicOverlay({ name: "SPHEREx images", color: "#F2D857", lineWidth: 1.5 });
        aladin.addOverlay(coverageLayerRef.current);
        trackLayerRef.current = A.graphicOverlay({ name: "Object track", color: "#A1CD3F", lineWidth: 2 });
        aladin.addOverlay(trackLayerRef.current);
        selectionLayerRef.current = A.graphicOverlay({ name: "Selected area", color: "#CCE58F", lineWidth: 2 });
        aladin.addOverlay(selectionLayerRef.current);
        try {
          markerLayerRef.current = A.catalog({
            name: "Markers",
            color: "#FF9E2C",
            sourceSize: 14,
            shape: "circle",
            displayLabel: true,
            labelColumn: "label",
            labelColor: "#FFE2B8",
            labelFont: "13px Inter, sans-serif",
          });
          aladin.addCatalog(markerLayerRef.current);
        } catch (err) {
          console.warn("Aladin marker layer unavailable", err);
        }
        aladinRef.current = aladin;
        // Aladin works out its size from the container, which React may not have laid out yet.
        requestAnimationFrame(() => {
          if (!cancelled) aladin.setFoV(DEFAULT_FOV_DEG);
        });
        setReady(true);
        onReady?.(aladin);
      });
    return () => {
      cancelled = true;
    };
    // Create the viewer once; later changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tell a pan apart from a pick. Aladin's own "click" event fires after the pointer is
  // released, so by then we already know how far it travelled.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    let start = null;
    const down = (e) => {
      start = { x: e.clientX, y: e.clientY };
      draggedRef.current = false;
    };
    const move = (e) => {
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_SLOP_PX) draggedRef.current = true;
    };
    const up = () => {
      start = null;
    };
    el.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    return () => {
      el.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
    };
  }, []);

  // The map is a canvas sized in JavaScript, so it has to be told when its box changes.
  useEffect(() => {
    if (!ready) return undefined;
    const id = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(id);
  }, [ready, expanded]);

  useEffect(() => {
    if (ready && aladinRef.current) aladinRef.current.setImageSurvey(surveyUrl(survey));
  }, [ready, survey]);

  useEffect(() => {
    if (!ready || !target) return;
    aladinRef.current.gotoRaDec(target.ra, target.dec);
    if (target.fov) aladinRef.current.setFoV(target.fov);
  }, [ready, target]);

  // SPHEREx image outlines, the way IRSA's viewer shows its coverage.
  useEffect(() => {
    const layer = coverageLayerRef.current;
    if (!ready || !layer) return;
    const A = window.A;
    layer.removeAll();
    if (!showCoverage || !footprints?.length) return;
    for (const corners of footprints) {
      if (corners?.length > 2) layer.add(A.polygon(corners.map(([ra, dec]) => [ra, dec])));
    }
  }, [ready, footprints, showCoverage]);

  // The box around the patch of sky the images below cover.
  useEffect(() => {
    const layer = selectionLayerRef.current;
    if (!ready || !layer) return;
    layer.removeAll();
    if (!selection) return;
    layer.add(window.A.polygon(skyBox(selection.ra, selection.dec, selection.sizeDeg)));
  }, [ready, selection]);

  // Labelled points: a featured star's positions, or the positions marked in a flag.
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!ready || !layer) return;
    const A = window.A;
    layer.removeAll();
    if (!markers?.length) return;
    layer.addSources(markers.map((m) => A.source(m.ra, m.dec, { label: m.label })));
  }, [ready, markers]);

  useEffect(() => {
    const layer = trackLayerRef.current;
    if (!ready || !layer) return;
    const A = window.A;
    layer.removeAll();
    if (!overlay) return;
    const { path = [], current } = overlay;
    if (path.length > 1) layer.add(A.polyline(path.map((p) => [p.ra, p.dec])));
    if (current) {
      layer.add(A.circle(current.ra, current.dec, 0.06));
      aladinRef.current.gotoRaDec(current.ra, current.dec);
    }
  }, [ready, overlay]);

  const current = SURVEYS.find((s) => s.id === survey);
  const credit = current ? pick(`survey.${current.key}.credit`, current.credit) : "";
  const coverageCount = footprints?.length ?? 0;

  return (
    <div className="sky-viewer-shell">
      <div ref={containerRef} className="sky-viewer" role="group" aria-label={t("map.label")} data-tour="map" />
      <div className="sky-tools">
        <select
          className="sky-survey"
          value={survey}
          onChange={(e) => setSurvey(e.target.value)}
          aria-label={t("map.survey")}
        >
          {SURVEYS.map((s) => (
            <option key={s.id} value={s.id}>
              {pick(`survey.${s.key}.label`, s.label)}
            </option>
          ))}
        </select>
        {coverageCount > 0 && (
          <label className="sky-toggle">
            <input type="checkbox" checked={showCoverage} onChange={(e) => setShowCoverage(e.target.checked)} />
            <span className="swatch" aria-hidden="true" />
            <span>{t("map.coverage", { n: coverageCount })}</span>
          </label>
        )}
        {onToggleExpand && (
          <button type="button" className="btn btn-ghost btn-small sky-expand" onClick={onToggleExpand}>
            {expanded ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 4v5H4M15 20v-5h5M4 15h5v5M20 9h-5V4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9V4h5M20 15v5h-5M4 15v5h5M20 9V4h-5" />
              </svg>
            )}
            {expanded ? t("map.shrink") : t("map.expand")}
          </button>
        )}
      </div>
      <p className="map-caption">
        {hint} {t("map.background", { credit })}
      </p>
    </div>
  );
}

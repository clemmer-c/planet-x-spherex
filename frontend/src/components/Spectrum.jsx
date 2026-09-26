import { useEffect, useMemo, useRef, useState } from "react";
import { fetchPhotometry } from "../api/client.js";
import { formatMicrons } from "../lib/bands.js";
import { niceTicks } from "../lib/lightcurve.js";
import {
  BAND_RANGES,
  FEATURES,
  PASS_COLORS,
  SPECTRUM_RANGE,
  WAVELENGTH_TICKS,
  passIndex,
  passLabels,
} from "../lib/spectrum.js";
import { useI18n } from "../i18n/I18n.jsx";

// "Spectrum": how bright the target is at each wavelength SPHEREx measured it.
//
// This is what makes SPHEREx different from every other all-sky survey: it doesn't take a picture
// in a few colours, it measures 102 colours (see lib/spectrum.js for how). We pick images of the
// target at a spread of filter positions in all six bands, measure the target in each (the same
// aperture photometry as "Brightness over time", services/photometry.py), and plot brightness
// against the exact wavelength each image saw.
//
// planner({ perBand, mjd, signal }) -> { jobs: [{ frame, target, center }], visit? }
//   spot mode: images of a fixed position from every sky pass
//   object mode: images from the one visit nearest the frame on screen (it moves, so its brightness
//   changes with distance; one visit keeps that small)
// anchorMjd: date of the frame on screen (object mode uses it to choose the visit)

const CONCURRENCY = 3;
// Quick look: a spread of each band (more in band 4, which is widest and has the ice and methane
// features). "All 102 channels" measures up to 17 per band, one per channel.
export const QUICK_PER_BAND = { 1: 6, 2: 6, 3: 6, 4: 9, 5: 5, 6: 5 };
export const FULL_PER_BAND = { 1: 17, 2: 17, 3: 17, 4: 17, 5: 17, 6: 17 };
const HEIGHT = 300;
const M = { left: 58, right: 14, top: 52, bottom: 34 };

function formatFlux(v) {
  const a = Math.abs(v);
  if (a === 0) return "0";
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3);
}

export default function Spectrum({ planner, anchorMjd, subject, kind = "spot" }) {
  const { t, dateFmt } = useI18n();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState("quick");
  const [usedMjd, setUsedMjd] = useState(null);
  const [plan, setPlan] = useState({ status: "idle" }); // idle | loading | ready | error
  const [points, setPoints] = useState({}); // job index -> measurement
  const [hover, setHover] = useState(null);
  const [width, setWidth] = useState(560);
  const [logScale, setLogScale] = useState(false);
  const [showFeatures, setShowFeatures] = useState(true);
  const boxRef = useRef(null);
  const plannerRef = useRef(planner);
  plannerRef.current = planner;

  // A new target (new planner) starts over.
  useEffect(() => {
    setPlan({ status: "idle" });
    setPoints({});
    setUsedMjd(null);
    setDetail("quick");
  }, [planner]);

  // Choose the images to measure. The request is held in a ref rather than cancelled by this
  // effect, because setting "loading" re-runs the effect; a new target or unmounting cancels it.
  const planRequest = useRef(null);
  useEffect(() => {
    if (!open || plan.status !== "idle") return;
    const mjd = usedMjd ?? anchorMjd ?? null;
    setUsedMjd(mjd);
    startPlan(detail === "full" ? FULL_PER_BAND : QUICK_PER_BAND, mjd);
    // usedMjd/anchorMjd are read when planning starts, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan.status, detail]);
  useEffect(() => () => planRequest.current?.abort(), [planner]);

  function startPlan(perBand, mjd, keepByUrl = null) {
    planRequest.current?.abort();
    const controller = new AbortController();
    planRequest.current = controller;
    setPlan({ status: "loading" });
    plannerRef
      .current({ perBand, mjd, signal: controller.signal })
      .then((r) => {
        if (keepByUrl) {
          const kept = {};
          r.jobs.forEach((j, i) => {
            const p = keepByUrl.get(j.frame.access_url);
            if (p && p.status !== "loading") kept[i] = p;
          });
          setPoints(kept);
        }
        setPlan({ status: "ready", jobs: r.jobs, visit: r.visit ?? null });
      })
      .catch((err) => err.name !== "AbortError" && setPlan({ status: "error", error: err.message }));
  }

  // Measure them, a few at a time. Already-measured images (same URL) are kept when adding detail.
  useEffect(() => {
    if (!open || plan.status !== "ready") return undefined;
    const controller = new AbortController();
    const queue = plan.jobs.map((_, i) => i).filter((i) => !points[i]);
    let cancelled = false;
    const worker = async () => {
      while (queue.length && !cancelled) {
        const i = queue.shift();
        const job = plan.jobs[i];
        const base = { t: Date.parse(job.frame.time_start), band: job.frame.detector };
        setPoints((p) => ({ ...p, [i]: { ...base, status: "loading" } }));
        try {
          const r = await fetchPhotometry(job.frame, job.target, job.center, { signal: controller.signal });
          setPoints((p) => ({
            ...p,
            [i]: { ...base, status: r.status, flux: r.flux_mjy, err: r.err_mjy, ab: r.ab_mag, wl: r.wavelength_um },
          }));
        } catch (err) {
          if (err.name === "AbortError") return;
          setPoints((p) => ({ ...p, [i]: { ...base, status: "error" } }));
        }
      }
    };
    for (let k = 0; k < CONCURRENCY; k += 1) worker();
    return () => {
      cancelled = true;
      controller.abort();
      setPoints((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v.status !== "loading")));
    };
    // points is read only to skip images already measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Going from a quick look to all channels: keep what was measured, by image URL.
  function measureAll() {
    const byUrl = new Map((plan.jobs ?? []).map((j, i) => [j.frame.access_url, points[i]]));
    setDetail("full");
    startPlan(FULL_PER_BAND, usedMjd, byUrl);
  }

  function replanAt(mjd) {
    setUsedMjd(mjd);
    setPoints({});
    setPlan({ status: "idle" });
  }

  const list = useMemo(
    () =>
      Object.entries(points)
        .map(([i, p]) => ({ ...p, i: Number(i) }))
        .sort((a, b) => (a.wl ?? 0) - (b.wl ?? 0)),
    [points],
  );
  const measured = list.filter((p) => p.status === "ok" && Number.isFinite(p.wl) && Number.isFinite(p.flux));
  const tooBright = list.filter((p) => p.status === "saturated");
  const pending = list.filter((p) => p.status === "loading").length;
  const total = plan.jobs?.length ?? 0;
  const done = list.filter((p) => p.status !== "loading").length;
  const passes = useMemo(() => passLabels(list.filter((p) => p.status === "ok" || p.status === "saturated")), [list]);
  const monthFmt = dateFmt({ month: "short", year: "numeric" });
  const dayFmt = dateFmt({ month: "short", day: "numeric", year: "numeric" });
  const passName = (g) => {
    const a = monthFmt.format(new Date(g.start));
    const b = monthFmt.format(new Date(g.end));
    return a === b ? a : `${a} – ${b}`;
  };

  // Y range: linear from 0 (or below, for faint noisy points) or log.
  const positive = measured.filter((p) => p.flux > 0);
  const canLog = positive.length >= 3;
  const useLog = logScale && canLog;
  let yr = null;
  if (measured.length) {
    if (useLog) {
      const lo = Math.min(...positive.map((p) => p.flux));
      const hi = Math.max(...positive.map((p) => p.flux + Math.max(p.err || 0, 0)));
      yr = [Math.log10(lo) - 0.15, Math.log10(hi) + 0.1];
    } else {
      const lo = Math.min(0, ...measured.map((p) => p.flux - (p.err || 0)));
      const hi = Math.max(...measured.map((p) => p.flux + (p.err || 0)));
      const pad = (hi - lo) * 0.08 || 1;
      yr = [lo < 0 ? lo - pad : 0, hi + pad];
    }
  }
  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const X = (wl) => M.left + ((wl - SPECTRUM_RANGE[0]) / (SPECTRUM_RANGE[1] - SPECTRUM_RANGE[0])) * plotW;
  const Yv = (v) => (useLog ? Math.log10(Math.max(v, 10 ** yr[0])) : v);
  const Y = (v) => M.top + (1 - (Yv(v) - yr[0]) / (yr[1] - yr[0])) * plotH;
  const yTicks = !yr
    ? []
    : useLog
      ? logTicks(yr[0], yr[1])
      : niceTicks(yr[0], yr[1], 4).filter((v) => v >= yr[0] && v <= yr[1]);
  const xTicks = WAVELENGTH_TICKS.filter((w) => plotW > 420 || Number.isInteger(w));

  const hovered = hover != null ? list.find((p) => p.i === hover) : null;
  const onMove = (event) => {
    if (!yr && !tooBright.length) return;
    const box = event.currentTarget.getBoundingClientRect();
    const mx = event.clientX - box.left;
    const my = event.clientY - box.top;
    let best = null;
    let bestD = Infinity;
    for (const p of [...measured, ...tooBright.filter((q) => Number.isFinite(q.wl))]) {
      const py = p.status === "ok" && yr ? Y(p.flux) : M.top + 7;
      const d = Math.hypot(X(p.wl) - mx, py - my);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    setHover(best && bestD < 26 ? best.i : null);
  };

  const visit = plan.visit;
  const outsideVisit =
    kind === "object" && visit && anchorMjd != null && (anchorMjd < visit.start - 1 || anchorMjd > visit.end + 1);
  const bandsMeasured = new Set(measured.map((p) => p.band)).size;

  return (
    <details className="lightcurve spectrum" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="field-label">{t("spectrum.title")}</span>{" "}
        <span className="muted small">
          {open ? t("spectrum.summaryOpen", { subject: subject ?? t("spectrum.centre") }) : t("spectrum.summaryClosed")}
        </span>
      </summary>

      <div className="lightcurve-body" ref={boxRef}>
        <p className="small spectrum-intro">{t(kind === "object" ? "spectrum.introObject" : "spectrum.introSpot")}</p>

        {plan.status === "loading" && (
          <p className="muted small" aria-live="polite">
            {t(kind === "object" ? "spectrum.planningObject" : "spectrum.planningSpot")}
          </p>
        )}
        {plan.status === "error" && (
          <div className="alert small" role="alert">
            <p>{t("spectrum.planError", { error: plan.error })}</p>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setPlan({ status: "idle" })}>
              {t("common.tryAgain")}
            </button>
          </div>
        )}
        {plan.status === "ready" && total === 0 && <p className="muted small">{t("spectrum.none")}</p>}
        {visit && (
          <p className="muted small">
            {t("spectrum.visit", {
              start: dayFmt.format(new Date((visit.start - 40587) * 864e5)),
              end: dayFmt.format(new Date((visit.end - 40587) * 864e5)),
              bands: visit.bands,
            })}
          </p>
        )}
        {outsideVisit && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => replanAt(anchorMjd)}>
            {t("spectrum.useFrameDate")}
          </button>
        )}
        {pending > 0 && (
          <div className="spectrum-progress" aria-live="polite">
            <span className="muted small">{t("spectrum.measuring", { done, total })}</span>
            <span className="progress-bar" aria-hidden="true">
              <span style={{ width: `${total ? (100 * done) / total : 0}%` }} />
            </span>
          </div>
        )}

        {!pending && tooBright.length > 0 && !measured.length && (
          <p className="small hint">{t("spectrum.allTooBright")}</p>
        )}

        {plan.status === "ready" && total > 0 && (
          <div className="lightcurve-chart" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
            <svg
              width={width}
              height={HEIGHT}
              viewBox={`0 0 ${width} ${HEIGHT}`}
              role="img"
              aria-label={t("spectrum.aria", { n: measured.length, bands: bandsMeasured })}
            >
              {/* The six bands, as faint strips with their numbers. */}
              <text className="sp-band-title" x={M.left - 8} y={M.top - 38} textAnchor="end">
                {t("spectrum.bandsLabel")}
              </text>
              {Object.entries(BAND_RANGES).map(([b, [lo, hi]]) => (
                <g key={b} className={`sp-band${Number(b) % 2 ? " is-odd" : ""}`}>
                  <rect x={X(lo)} y={M.top} width={Math.max(0, X(hi) - X(lo))} height={plotH} />
                  <text x={(X(lo) + X(hi)) / 2} y={M.top - 38} textAnchor="middle">
                    {b}
                  </text>
                </g>
              ))}
              {showFeatures &&
                featureMarks(FEATURES, X, (f) => (f.id === "ice" ? t("feature.ice.short") : f.label)).map((m) => (
                  <g key={m.key} className={`sp-feature sp-${m.id}`}>
                    <line x1={m.x} x2={m.x} y1={M.top - (m.row ? 8 : 20)} y2={M.top + plotH} />
                    <text x={m.x} y={M.top - (m.row ? 10 : 22)} textAnchor="middle">
                      {m.label}
                    </text>
                  </g>
                ))}
              {yTicks.map((v) => (
                <g key={v} className="lc-grid">
                  <line x1={M.left} x2={width - M.right} y1={Y(v)} y2={Y(v)} />
                  <text x={M.left - 8} y={Y(v) + 4} textAnchor="end">
                    {formatFlux(v)}
                  </text>
                </g>
              ))}
              {yr && (
                <text className="lc-axis-title" x={12} y={M.top + plotH / 2} transform={`rotate(-90 12 ${M.top + plotH / 2})`} textAnchor="middle">
                  mJy
                </text>
              )}
              {xTicks.map((w) => (
                <text key={w} className="lc-xtick" x={X(w)} y={HEIGHT - 14} textAnchor="middle">
                  {w}
                </text>
              ))}
              <text className="lc-xtick sp-xtitle" x={width - M.right} y={HEIGHT - 1} textAnchor="end">
                {t("spectrum.xAxis")}
              </text>
              <line className="lc-baseline" x1={M.left} x2={width - M.right} y1={M.top + plotH} y2={M.top + plotH} />

              {tooBright
                .filter((p) => Number.isFinite(p.wl))
                .map((p) => (
                  <path key={p.i} className="lc-saturated" d={`M${X(p.wl) - 5} ${M.top + 3}h10l-5 8z`} />
                ))}

              {yr &&
                measured.map((p) => (
                  <g key={p.i} className={`lc-point${p.i === hover ? " is-hover" : ""}`}>
                    {p.err > 0 && (
                      <line x1={X(p.wl)} x2={X(p.wl)} y1={Y(p.flux - p.err)} y2={Y(p.flux + p.err)} />
                    )}
                    <circle
                      cx={X(p.wl)}
                      cy={Y(p.flux)}
                      r={4.5}
                      style={{ fill: PASS_COLORS[passIndex(passes, p.t) % PASS_COLORS.length] }}
                    />
                  </g>
                ))}
            </svg>
            {hovered && Number.isFinite(hovered.wl) && (
              <div
                className="lc-tooltip"
                style={{
                  left: Math.min(X(hovered.wl) + 12, width - 190),
                  top: hovered.status === "ok" && yr ? Math.max(0, Y(hovered.flux) - 30) : 0,
                }}
              >
                <strong>
                  {formatMicrons(hovered.wl)} · {t("spectrum.bandN", { band: hovered.band })}
                </strong>
                <span>{dayFmt.format(new Date(hovered.t))}</span>
                {hovered.status === "ok" ? (
                  <span>
                    {formatFlux(hovered.flux)} ± {formatFlux(hovered.err)} mJy
                    {hovered.ab != null && ` · AB ${hovered.ab.toFixed(2)}`}
                  </span>
                ) : (
                  <span>{t("lightcurve.tooBright")}</span>
                )}
              </div>
            )}
          </div>
        )}

        {plan.status === "ready" && total > 0 && (
          <div className="spectrum-options">
            {passes.length > 1 && (
              <div className="lc-legend small" aria-label={t("spectrum.passLegend")}>
                <span className="muted">{t("spectrum.passLegend")}</span>
                {passes.map((g, k) => (
                  <span key={g.start} className="sp-pass">
                    <span className="sp-swatch" style={{ background: PASS_COLORS[k % PASS_COLORS.length] }} aria-hidden="true" />
                    {passName(g)}
                  </span>
                ))}
              </div>
            )}
            <div className="view-options">
              <label className="check">
                <input type="checkbox" checked={showFeatures} onChange={(e) => setShowFeatures(e.target.checked)} />
                <span>{t("spectrum.markFeatures")}</span>
              </label>
              {canLog && (
                <label className="check">
                  <input type="checkbox" checked={logScale} onChange={(e) => setLogScale(e.target.checked)} />
                  <span>{t("spectrum.logScale")}</span>
                </label>
              )}
            </div>
          </div>
        )}

        {tooBright.length > 0 && measured.length > 0 && (
          <p className="muted small">{t("spectrum.someTooBright", { n: tooBright.length })}</p>
        )}
        {passes.length > 1 && measured.length > 0 && <p className="muted small">{t("spectrum.passNote")}</p>}

        {detail === "quick" && plan.status === "ready" && !pending && total > 0 && (
          <button type="button" className="btn btn-ghost btn-small" onClick={measureAll}>
            {t("spectrum.measureAll", { n: total })}
          </button>
        )}

        <details className="learn-more spectrum-features">
          <summary>{t("spectrum.whatDipsMean")}</summary>
          <p className="small">{t("spectrum.readingIntro")}</p>
          <ul className="feature-list small">
            {FEATURES.map((f) => (
              <li key={f.id}>
                <strong>
                  {t(`feature.${f.id}.name`)} ({f.id === "ice" ? t("feature.ice.short") : f.label})
                </strong>{" "}
                {t(`feature.${f.id}.text`)}
              </li>
            ))}
          </ul>
          <p className="small">{t("spectrum.shapesTitle")}</p>
          <ul className="feature-list small">
            {[0, 1, 2].map((k) => (
              <li key={k}>{t(`spectrum.shape${k}`)}</li>
            ))}
          </ul>
          <p className="muted small">{t("spectrum.caveat")}</p>
        </details>

        {list.length > 0 && !pending && (
          <details className="lc-table">
            <summary className="small">{t("common.showTable")}</summary>
            <table className="small">
              <thead>
                <tr>
                  <th scope="col">{t("spectrum.colWavelength")}</th>
                  <th scope="col">{t("spectrum.colBand")}</th>
                  <th scope="col">{t("lightcurve.colBrightness")}</th>
                  <th scope="col">{t("lightcurve.colDate")}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.i}>
                    <td>{p.wl != null ? formatMicrons(p.wl) : "–"}</td>
                    <td>{p.band}</td>
                    <td>
                      {p.status === "ok"
                        ? `${formatFlux(p.flux)} ± ${formatFlux(p.err)}`
                        : p.status === "saturated"
                          ? t("lightcurve.tooBrightShort")
                          : p.status === "off_image"
                            ? t("lightcurve.offImage")
                            : t("lightcurve.couldntMeasure")}
                    </td>
                    <td>{dayFmt.format(new Date(p.t))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>
    </details>
  );
}

// Marker lines for the molecules, with labels staggered onto two rows where they'd overlap.
function featureMarks(features, X, labelOf) {
  const marks = features
    .flatMap((f) => f.lines.map((wl) => ({ id: f.id, key: `${f.id}-${wl}`, x: X(wl), label: labelOf(f) })))
    .sort((a, b) => a.x - b.x);
  const lastX = [-Infinity, -Infinity];
  for (const m of marks) {
    const width = m.label.length * 6.5 + 6;
    m.row = m.x - lastX[0] >= width ? 0 : m.x - lastX[1] >= width ? 1 : 0;
    lastX[m.row] = m.x;
  }
  return marks;
}

function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.floor(lo); e <= Math.ceil(hi); e += 1) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e;
      const l = Math.log10(v);
      if (l >= lo && l <= hi) out.push(v);
    }
  }
  return out.length > 6 ? out.filter((v) => /^1/.test(v.toExponential())) : out;
}

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchPhotometry } from "../api/client.js";
import { formatMicrons } from "../lib/bands.js";
import { RAMP_STOPS, measureOrder, niceTicks, rampColor, timeRange, timeTicks, valueRange } from "../lib/lightcurve.js";

// "Brightness over time": how bright the target was in each frame (backend services/photometry.py).
//
// Each dot is one frame, coloured by the exact wavelength that frame saw (SPHEREx's filters
// change colour across the detector), because a star really is brighter at some wavelengths than
// others: compare dots of similar colour to judge whether it changed. Frames where the star
// overflowed the detector are shown along the top as "too bright to measure".
//
// Measured frame by frame, two at a time, reusing the pictures' cached cutouts. Up to AUTO_LIMIT
// frames are measured when the chart is opened; more on request.
const AUTO_LIMIT = 40;
const CONCURRENCY = 2;
const FULL_HEIGHT = 240;
const SHORT_HEIGHT = 80; // only "too bright" markers, no values to plot
const M = { left: 56, right: 14, top: 36, bottom: 30 };
const DAY_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const MONTH_FMT = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const FULL_FMT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function formatFlux(v) {
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
}

export default function LightCurve({ frames, index, centerFor, targetFor, band, subject, defaultOpen = false, onSelect }) {
  const [open, setOpen] = useState(defaultOpen);
  const [points, setPoints] = useState({}); // frame index -> measurement
  const [limit, setLimit] = useState(AUTO_LIMIT);
  const [hover, setHover] = useState(null);
  const [width, setWidth] = useState(560);
  const boxRef = useRef(null);
  const centerRef = useRef(centerFor);
  centerRef.current = centerFor;
  const targetRef = useRef(targetFor);
  targetRef.current = targetFor;

  useEffect(() => {
    setPoints({});
    setLimit(AUTO_LIMIT);
    setHover(null);
  }, [frames]);

  // Measure the frames, CONCURRENCY at a time.
  useEffect(() => {
    if (!open || !frames.length) return undefined;
    const controller = new AbortController();
    const queue = measureOrder(frames.length, limit).filter((i) => !points[i]);
    let cancelled = false;
    const worker = async () => {
      while (queue.length && !cancelled) {
        const i = queue.shift();
        const frame = frames[i];
        setPoints((p) => ({ ...p, [i]: { status: "loading", t: Date.parse(frame.time_start) } }));
        try {
          const r = await fetchPhotometry(frame, targetRef.current(frame), centerRef.current(frame), {
            signal: controller.signal,
          });
          setPoints((p) => ({
            ...p,
            [i]: {
              status: r.status,
              t: Date.parse(frame.time_start),
              flux: r.flux_mjy,
              err: r.err_mjy,
              ab: r.ab_mag,
              wl: r.wavelength_um,
            },
          }));
        } catch (err) {
          if (err.name === "AbortError") return;
          setPoints((p) => ({ ...p, [i]: { status: "error", t: Date.parse(frame.time_start) } }));
        }
      }
    };
    for (let k = 0; k < CONCURRENCY; k += 1) worker();
    return () => {
      cancelled = true;
      controller.abort();
      // Frames still marked "loading" were interrupted: forget them so they're measured next time.
      setPoints((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v.status !== "loading")));
    };
    // points is read only to skip frames already measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, frames, limit]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  const list = useMemo(
    () =>
      Object.entries(points)
        .map(([i, p]) => ({ ...p, i: Number(i) }))
        .sort((a, b) => a.t - b.t),
    [points],
  );
  const measured = list.filter((p) => p.status === "ok");
  const tooBright = list.filter((p) => p.status === "saturated");
  const pending = list.filter((p) => p.status === "loading").length;
  const wls = measured.map((p) => p.wl).filter(Number.isFinite);
  const wlMin = wls.length ? Math.min(...wls) : null;
  const wlMax = wls.length ? Math.max(...wls) : null;
  const wlT = (wl) => (wlMin == null || wlMax === wlMin || !Number.isFinite(wl) ? 0.5 : (wl - wlMin) / (wlMax - wlMin));

  const yr = valueRange(list);
  const xr = timeRange(list.filter((p) => p.status !== "error"));
  const HEIGHT = yr ? FULL_HEIGHT : SHORT_HEIGHT;
  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const X = (t) => M.left + ((t - xr[0]) / (xr[1] - xr[0])) * plotW;
  const Y = (v) => M.top + (1 - (v - yr[0]) / (yr[1] - yr[0])) * plotH;
  const yTicks = yr ? niceTicks(yr[0], yr[1], 4).filter((v) => v >= yr[0] && v <= yr[1]) : [];
  // Ticks whose label would run off either end are dropped.
  const xTicks = xr
    ? timeTicks(xr[0], xr[1], Math.max(3, Math.floor(plotW / 110))).filter((t) => {
        const x = M.left + ((t - xr[0]) / (xr[1] - xr[0])) * plotW;
        return x >= M.left + 24 && x <= width - M.right - 32;
      })
    : [];
  const longSpan = xr && xr[1] - xr[0] > 60 * 864e5;

  const hovered = hover != null ? list.find((p) => p.i === hover) : null;
  const drawable = list.filter((p) => p.status === "ok" || p.status === "saturated");

  const onMove = (event) => {
    if (!xr || !drawable.length) return;
    const box = event.currentTarget.getBoundingClientRect();
    const mx = event.clientX - box.left;
    const my = event.clientY - box.top;
    let best = null;
    let bestD = Infinity;
    for (const p of drawable) {
      const py = p.status === "ok" && yr ? Y(p.flux) : M.top - 10;
      const d = Math.hypot(X(p.t) - mx, py - my);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    setHover(bestD < 28 ? best.i : null);
  };

  return (
    <details className="lightcurve" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="field-label">Brightness over time</span>{" "}
        <span className="muted small">
          {open ? `band ${band ?? "?"}, measured at ${subject ?? "the centre of the picture"}` : "measure it in every frame"}
        </span>
      </summary>

      <div className="lightcurve-body" ref={boxRef}>
        {pending > 0 && (
          <p className="muted small" aria-live="polite">
            Measuring… {list.length - pending} of {Math.min(frames.length, limit)} frames done
          </p>
        )}
        {!pending && list.length > 0 && !measured.length && tooBright.length > 0 && (
          <p className="small hint">
            <strong>Too bright to measure.</strong> This star overflows SPHEREx's detectors in every frame: its brightest
            pixels hit the maximum the detector can record, so the true brightness is unknown. (The white core in the picture
            is filled in for display.) SPHEREx is built to map faint things; very bright stars are better measured by
            other telescopes.
          </p>
        )}

        {xr && (yr || tooBright.length > 0) && (
          <div className="lightcurve-chart" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
            <svg
              width={width}
              height={HEIGHT}
              viewBox={`0 0 ${width} ${HEIGHT}`}
              role="img"
              aria-label={`Brightness of the target in ${measured.length} frames${tooBright.length ? `; ${tooBright.length} too bright to measure` : ""}. A table follows.`}
            >
              {yr &&
                yTicks.map((v) => (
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
              {xTicks.map((t) => (
                <text key={t} className="lc-xtick" x={X(t)} y={HEIGHT - 8} textAnchor="middle">
                  {longSpan ? MONTH_FMT.format(new Date(t)) : DAY_FMT.format(new Date(t))}
                </text>
              ))}
              <line className="lc-baseline" x1={M.left} x2={width - M.right} y1={HEIGHT - M.bottom} y2={HEIGHT - M.bottom} />

              {tooBright.length > 0 && (
                <text className="lc-note" x={M.left} y={12} textAnchor="start">
                  ▽ too bright to measure
                </text>
              )}
              {tooBright.map((p) => (
                <path
                  key={p.i}
                  className={`lc-saturated${p.i === index ? " is-current" : ""}`}
                  d={`M${X(p.t) - 5} ${M.top - 14}h10l-5 8z`}
                />
              ))}

              {yr &&
                measured.map((p) => (
                  <g key={p.i} className={`lc-point${p.i === index ? " is-current" : ""}${p.i === hover ? " is-hover" : ""}`}>
                    {p.err > 0 && <line x1={X(p.t)} x2={X(p.t)} y1={Y(p.flux - p.err)} y2={Y(p.flux + p.err)} />}
                    <circle
                      cx={X(p.t)}
                      cy={Y(p.flux)}
                      r={p.i === index ? 6.5 : 4.5}
                      style={{ fill: rampColor(wlT(p.wl)) }}
                      onClick={() => onSelect?.(p.i)}
                    />
                  </g>
                ))}
            </svg>
            {hovered && (
              <div
                className="lc-tooltip"
                style={{
                  left: Math.min(X(hovered.t) + 12, width - 190),
                  top: hovered.status === "ok" ? Math.max(0, Y(hovered.flux) - 30) : 0,
                }}
              >
                <strong>Frame {hovered.i + 1}</strong>
                <span>{FULL_FMT.format(new Date(hovered.t))} UTC</span>
                {hovered.status === "ok" ? (
                  <>
                    <span>
                      {formatFlux(hovered.flux)} ± {formatFlux(hovered.err)} mJy
                      {hovered.ab != null && ` · AB ${hovered.ab.toFixed(2)}`}
                    </span>
                    <span>seen at {formatMicrons(hovered.wl)}</span>
                  </>
                ) : (
                  <span>too bright to measure</span>
                )}
                <span className="muted">click to show this frame</span>
              </div>
            )}
          </div>
        )}

        {wlMin != null && wlMax > wlMin && (
          <div className="lc-legend small">
            <span className="muted">Dot colour = wavelength seen</span>
            <span>{formatMicrons(wlMin)}</span>
            <span className="lc-ramp" style={{ background: `linear-gradient(90deg, ${RAMP_STOPS.join(", ")})` }} aria-hidden="true" />
            <span>{formatMicrons(wlMax)}</span>
          </div>
        )}
        {measured.length > 1 && (
          <p className="muted small">
            Each dot is one frame; the bars show the measurement uncertainty. Every frame sees the target at a slightly different
            wavelength, and most stars are brighter at some infrared wavelengths than others, so compare dots of a similar colour
            before deciding it changed.
          </p>
        )}
        {frames.length > limit && !pending && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setLimit(frames.length)}>
            Measured {Math.min(limit, frames.length)} of {frames.length} frames · measure all
          </button>
        )}

        {list.length > 0 && !pending && (
          <details className="lc-table">
            <summary className="small">Show as a table</summary>
            <table className="small">
              <thead>
                <tr>
                  <th scope="col">Frame</th>
                  <th scope="col">Date (UTC)</th>
                  <th scope="col">Brightness (mJy)</th>
                  <th scope="col">Wavelength</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.i}>
                    <td>{p.i + 1}</td>
                    <td>{FULL_FMT.format(new Date(p.t))}</td>
                    <td>
                      {p.status === "ok"
                        ? `${formatFlux(p.flux)} ± ${formatFlux(p.err)}`
                        : p.status === "saturated"
                          ? "too bright"
                          : p.status === "off_image"
                            ? "off the image"
                            : "couldn't measure"}
                    </td>
                    <td>{p.wl != null ? formatMicrons(p.wl) : "–"}</td>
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

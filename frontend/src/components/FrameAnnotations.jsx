import { projectToImage } from "../lib/tracking.js";
import { useI18n } from "../i18n/I18n.jsx";

// Drawn over a frame, in picture coordinates (0-100 both ways):
//   - the ring around the object being followed
//   - known asteroids and comets (solid ring and name if bright enough for SPHEREx to show,
//     a small dashed ring otherwise)
//   - in "What changed": leftover spots nobody can explain yet (dashed yellow squares)
//   - the visitor's own marks for "Flag something that moved": a crosshair on this frame, and
//     small dots where they marked the same thing in other frames, so the path is easy to follow
const MAX_LABELS = 8;
export const DEFAULT_SPOTS = 6;

export default function FrameAnnotations({
  center,
  marker,
  known,
  changes,
  showAllSpots,
  marks = [],
  currentKey,
  onSpotClick,
}) {
  const { t } = useI18n();
  const objects = known?.status === "ready" ? known.objects ?? [] : [];
  const bright = objects.filter((o) => o.likely_visible).slice(0, MAX_LABELS);
  const faint = objects.filter((o) => !o.likely_visible).slice(0, 20);
  const spots = changes?.status === "ready" ? changes.data.residuals.filter((r) => r.unexplained) : [];
  const shownSpots = showAllSpots ? spots : spots.slice(0, DEFAULT_SPOTS);
  const project = (p) => projectToImage(p.ra, p.dec, center.ra, center.dec, center.size);
  const otherMarks = marks.filter((m) => m.key !== currentKey).map((m) => ({ ...m, p: project(m) })).filter((m) => m.p);
  const thisMark = marks.find((m) => m.key === currentKey);
  const thisPoint = thisMark ? project(thisMark) : null;
  // Marks are kept in time order, so this line is the path the object took.
  const path = marks.map(project).filter(Boolean);

  return (
    <svg className="frame-annotations" viewBox="0 0 100 100" aria-hidden="true">
      {marker && (
        <>
          <circle className="ring" cx={marker.x * 100} cy={marker.y * 100} r="7" />
          <circle className="ring-pulse" cx={marker.x * 100} cy={marker.y * 100} r="7" />
        </>
      )}

      {faint.map((o) => (
        <circle key={o.name} className="known-faint" cx={o.x * 100} cy={o.y * 100} r="2.2" />
      ))}
      {bright.map((o) => {
        const x = o.x * 100;
        const y = o.y * 100;
        const right = x < 70;
        return (
          <g key={o.name} className="known">
            <circle cx={x} cy={y} r="3.4" />
            <text x={right ? x + 4.6 : x - 4.6} y={y + 1} textAnchor={right ? "start" : "end"}>
              {o.name}
            </text>
          </g>
        );
      })}

      {shownSpots.map((s, i) => (
        <rect
          key={`${s.x},${s.y}`}
          className={`spot${onSpotClick ? " is-clickable" : ""}`}
          x={s.x * 100 - 2.6}
          y={s.y * 100 - 2.6}
          width="5.2"
          height="5.2"
          onClick={
            onSpotClick
              ? (e) => {
                  e.stopPropagation();
                  onSpotClick(s);
                }
              : undefined
          }
        >
          <title>{t("changes.spotTitle", { i: i + 1, snr: s.snr.toFixed(0) })}</title>
        </rect>
      ))}

      {path.length > 1 && (
        <polyline className="mark-path" points={path.map((p) => `${p.x * 100},${p.y * 100}`).join(" ")} />
      )}
      {otherMarks.map((m) => (
        <circle key={m.key} className="mark-other" cx={m.p.x * 100} cy={m.p.y * 100} r="1.2" />
      ))}
      {thisPoint && (
        <g className="mark-here">
          <circle cx={thisPoint.x * 100} cy={thisPoint.y * 100} r="3" />
          <path
            d={`M${thisPoint.x * 100 - 5} ${thisPoint.y * 100}h2.4M${thisPoint.x * 100 + 2.6} ${thisPoint.y * 100}h2.4M${thisPoint.x * 100} ${thisPoint.y * 100 - 5}v2.4M${thisPoint.x * 100} ${thisPoint.y * 100 + 2.6}v2.4`}
          />
        </g>
      )}
    </svg>
  );
}

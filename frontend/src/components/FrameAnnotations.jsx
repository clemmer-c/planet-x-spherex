import { projectToImage } from "../lib/tracking.js";
import { rateArrow } from "../lib/motion.js";
import { useI18n } from "../i18n/I18n.jsx";

// Drawn over a frame, in picture coordinates (0-100 both ways):
//   - the ring around the object being followed
//   - known asteroids and comets (solid ring and name if bright enough for SPHEREx to show,
//     a small dashed ring otherwise), with an arrow showing which way each is heading
//   - tracks: where the followed object and known asteroids are across the whole sequence
//   - arrows: where the followed object goes next
//   - in "What changed": leftover spots nobody can explain yet (dashed yellow squares)
//   - the visitor's own marks for "Flag something that moved": a crosshair on this frame, and
//     small dots where they marked the same thing in other frames, so the path is easy to follow
//
// zoom: the viewer's zoom. Marks, labels and lines keep the same size on screen as you zoom in
// (sizes are divided by it, and stroke widths follow the --k CSS variable).
const MAX_LABELS = 8;
export const DEFAULT_SPOTS = 6;

function arrowHead(a, size) {
  const dx = a.x2 - a.x1;
  const dy = a.y2 - a.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const bx = a.x2 * 100 - ux * size;
  const by = a.y2 * 100 - uy * size;
  const w = size * 0.55;
  return `${a.x2 * 100},${a.y2 * 100} ${bx - uy * w},${by + ux * w} ${bx + uy * w},${by - ux * w}`;
}

function Arrow({ a, cls, k }) {
  return (
    <g className={`arrow ${cls ?? ""}`}>
      <line x1={a.x1 * 100} y1={a.y1 * 100} x2={a.x2 * 100} y2={a.y2 * 100} />
      <polygon points={arrowHead(a, 2.6 * k)} />
    </g>
  );
}

export default function FrameAnnotations({
  center,
  marker,
  known,
  changes,
  showAllSpots,
  marks = [],
  currentKey,
  onSpotClick,
  zoom = 1,
  sizeDeg,
  showMotion = true,
  arrows = [],
  tracks = [],
}) {
  const { t } = useI18n();
  const k = 1 / zoom;
  const ringK = zoom ** -0.8; // the ring shrinks a little less: it frames the object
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
  const size = sizeDeg ?? center.size;

  return (
    <svg className="frame-annotations" viewBox="0 0 100 100" aria-hidden="true" style={{ "--k": k }}>
      {showMotion &&
        tracks.map((tr) =>
          tr.points.length > 1 ? (
            <g key={tr.id} className={`track ${tr.cls ?? ""}`}>
              <polyline points={tr.points.map((p) => `${p.x * 100},${p.y * 100}`).join(" ")} />
              {tr.points.map((p, i) => (
                <circle key={i} cx={p.x * 100} cy={p.y * 100} r={0.7 * k} />
              ))}
            </g>
          ) : null,
        )}

      {marker && (
        <>
          <circle className="ring" cx={marker.x * 100} cy={marker.y * 100} r={7 * ringK} />
          <circle className="ring-pulse" cx={marker.x * 100} cy={marker.y * 100} r={7 * ringK} />
        </>
      )}
      {showMotion && arrows.map((a) => <Arrow key={a.id} a={a} cls={a.cls} k={k} />)}

      {faint.map((o) => (
        <circle key={o.name} className="known-faint" cx={o.x * 100} cy={o.y * 100} r={2.2 * k} />
      ))}
      {bright.map((o) => {
        const x = o.x * 100;
        const y = o.y * 100;
        const right = x < 70;
        const arrow = showMotion ? rateArrow(o, size) : null;
        return (
          <g key={o.name} className="known">
            {arrow && <Arrow a={arrow} cls="arrow-known" k={k} />}
            <circle cx={x} cy={y} r={3.4 * k} />
            <text x={right ? x + 4.6 * k : x - 4.6 * k} y={y + 1 * k} textAnchor={right ? "start" : "end"}>
              {o.name}
            </text>
          </g>
        );
      })}

      {shownSpots.map((s, i) => (
        <rect
          key={`${s.x},${s.y}`}
          className={`spot${onSpotClick ? " is-clickable" : ""}`}
          x={s.x * 100 - 2.6 * k}
          y={s.y * 100 - 2.6 * k}
          width={5.2 * k}
          height={5.2 * k}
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
        <circle key={m.key} className="mark-other" cx={m.p.x * 100} cy={m.p.y * 100} r={1.2 * k} />
      ))}
      {thisPoint && (
        <g className="mark-here">
          <circle cx={thisPoint.x * 100} cy={thisPoint.y * 100} r={3 * k} />
          <path
            d={`M${thisPoint.x * 100 - 5 * k} ${thisPoint.y * 100}h${2.4 * k}M${thisPoint.x * 100 + 2.6 * k} ${thisPoint.y * 100}h${2.4 * k}M${thisPoint.x * 100} ${thisPoint.y * 100 - 5 * k}v${2.4 * k}M${thisPoint.x * 100} ${thisPoint.y * 100 + 2.6 * k}v${2.4 * k}`}
          />
        </g>
      )}
    </svg>
  );
}

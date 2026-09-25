import { DEFAULT_SPOTS } from "./FrameAnnotations.jsx";

const KIND_TEXT = {
  "other visits": "compared with SPHEREx's other visits to this spot, months earlier or later",
  "same visit": "compared with frames from this visit taken hours apart (no other visits yet)",
  all: "compared with every frame of this spot",
};

// Under the picture in "What changed": what the colours mean, what the usual sky was made from,
// and what's left over in this frame - explained (known objects) or not (worth a look).
export default function ChangesPanel({ reference, changes, band, showAll, onShowAll, onMark }) {
  const data = changes?.status === "ready" ? changes.data : null;
  const matched = data ? data.residuals.filter((r) => r.match) : [];
  const unexplained = data ? data.residuals.filter((r) => r.unexplained) : [];
  const onStars = data ? data.residuals.filter((r) => r.on_star).length : 0;

  return (
    <div className="changes-panel">
      <div className="legend-row" aria-label="Colour key">
        <span className="legend-item">
          <span className="legend-swatch swatch-brighter" aria-hidden="true" /> Brighter than usual: something is here now
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-fainter" aria-hidden="true" /> Fainter than usual: something was here, or dimmed
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-spot" aria-hidden="true" /> Unexplained change
        </span>
      </div>
      <p className="muted small">
        Band {band}. Each frame is {data ? KIND_TEXT[data.reference_kind] ?? "compared with the usual sky" : "compared with the usual sky"}
        {reference.status === "ready" && ` (${reference.framesUsed} images over about ${reference.passes} visit${reference.passes === 1 ? "" : "s"})`}.
        Stars that stayed put cancel out; faint leftovers around bright stars are normal, because every frame sees them at
        a slightly different wavelength.
      </p>

      {changes?.status === "loading" && <p className="muted small">Looking for changes in this frame…</p>}
      {changes?.status === "error" && <p className="alert small">{changes.error}</p>}
      {data && (
        <>
          {matched.length > 0 && (
            <p className="small">
              <strong>Explained:</strong>{" "}
              {matched.map((m, i) => (
                <span key={m.match}>
                  {i > 0 && ", "}
                  {m.match}
                </span>
              ))}{" "}
              <span className="muted">(known object{matched.length > 1 ? "s" : ""}, labelled on the picture)</span>
            </p>
          )}
          {unexplained.length === 0 ? (
            <p className="small">
              <strong>Nothing unexplained</strong> in this frame
              {onStars > 0 ? ` (${onStars} small leftover${onStars > 1 ? "s" : ""} on bright stars ignored)` : ""}.
            </p>
          ) : (
            <div className="small">
              <p>
                <strong>
                  {unexplained.length} unexplained change{unexplained.length > 1 ? "s" : ""}
                </strong>{" "}
                (dashed yellow squares{!showAll && unexplained.length > DEFAULT_SPOTS ? `, strongest ${DEFAULT_SPOTS} shown` : ""}). Most
                are cosmic rays, particles that hit the detector in just one frame. Something that shows up again in the
                next frames, a little further along a straight line, could be an unknown asteroid.
              </p>
              <div className="button-row">
                {unexplained.length > DEFAULT_SPOTS && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onShowAll(!showAll)}>
                    {showAll ? `Show the strongest ${DEFAULT_SPOTS}` : `Show all ${unexplained.length}`}
                  </button>
                )}
                {onMark && unexplained[0] && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onMark(unexplained[0])}>
                    Mark the strongest one
                  </button>
                )}
              </div>
            </div>
          )}
          {data.known_error && <p className="muted small">Known objects unavailable right now: {data.known_error}</p>}
        </>
      )}
    </div>
  );
}

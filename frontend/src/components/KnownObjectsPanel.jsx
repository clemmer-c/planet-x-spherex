// Under the picture: the known asteroids, comets and planets inside it at the time of this frame
// (from SkyBoT, IMCCE Paris Observatory), brightest first.
const SHOWN = 6;

export default function KnownObjectsPanel({ known }) {
  if (!known) return null;
  if (known.status === "loading") return <p className="muted small">Checking for known asteroids and comets…</p>;
  if (known.status === "error") return <p className="muted small">Known objects unavailable right now: {known.error}</p>;
  const objects = known.objects ?? [];
  const visible = objects.filter((o) => o.likely_visible);
  const faint = objects.length - visible.length;

  return (
    <details className="known-panel" open={visible.length > 0}>
      <summary>
        <span className="field-label">Known objects in this frame</span>{" "}
        <span className="muted small">
          {objects.length === 0
            ? "none"
            : `${visible.length} bright enough to see${faint ? `, ${faint} too faint` : ""}`}
        </span>
      </summary>
      {objects.length === 0 ? (
        <p className="muted small">No known asteroid or comet was in this patch of sky at that moment.</p>
      ) : (
        <ul className="known-list">
          {[...visible, ...objects.filter((o) => !o.likely_visible)].slice(0, SHOWN).map((o) => (
            <li key={o.name}>
              <span className={`known-dot${o.likely_visible ? "" : " is-faint"}`} aria-hidden="true" />
              <span>
                <a href={o.link} target="_blank" rel="noreferrer">
                  {o.name}
                </a>{" "}
                <span className="muted">
                  · {o.kind}
                  {o.vmag != null && ` · magnitude ${o.vmag.toFixed(1)}`}
                  {o.rate_arcsec_per_hour != null && ` · moves ${(o.rate_arcsec_per_hour / 6.15).toFixed(1)} px/hour`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        Positions from SkyBoT (IMCCE, Paris Observatory). "Bright enough to see" is a rough guide: SPHEREx shows
        asteroids down to about magnitude 17 in a single image.
      </p>
    </details>
  );
}

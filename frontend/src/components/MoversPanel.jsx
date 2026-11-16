import { useI18n } from "../i18n/I18n.jsx";

// "Moving through this view": known asteroids and comets that cross this patch of sky during the
// sequence, found automatically (FramePlayer looks up a handful of frames spread through it).
// Each one's track is drawn on the picture; "Show me" jumps to a frame where it is and highlights
// its track. Anything that moves but isn't on this list is what "What changed" is for.
const SHOWN = 6;

export default function MoversPanel({ scan, movers, frames, highlight, onHighlight, onGoTo, onSwitchToChanges }) {
  const { t, dateFmt } = useI18n();
  if (scan.status === "idle") return null;
  const day = dateFmt({ month: "short", day: "numeric" });
  const tracked = movers.filter((m) => m.points.length > 1);
  const once = movers.length - tracked.length;
  const scanning = scan.status === "scanning";

  return (
    <section className="movers-panel" aria-labelledby="movers-title">
      <div className="movers-head">
        <h3 id="movers-title" className="field-label">
          {t("movers.title")}
        </h3>
        <span className="muted small" aria-live="polite">
          {scanning ? t("movers.scanning", { done: scan.done, total: scan.total }) : t("movers.found", { n: movers.length })}
        </span>
      </div>
      {scanning && (
        <div className="movers-progress" aria-hidden="true">
          <span style={{ width: `${(scan.done / Math.max(1, scan.total)) * 100}%` }} />
        </div>
      )}
      {!scanning && movers.length === 0 && <p className="muted small">{t("movers.none")}</p>}
      {movers.length > 0 && (
        <ul className="movers-list">
          {movers.slice(0, SHOWN).map((m) => {
            const first = m.points[0];
            const when = frames[first.index]?.time_start;
            return (
              <li key={m.name} className={highlight === m.name ? "is-highlight" : undefined}>
                <span className={`known-dot${m.likely_visible ? "" : " is-faint"}`} aria-hidden="true" />
                <span className="movers-name">
                  <a href={m.link} target="_blank" rel="noreferrer">
                    {m.name}
                  </a>
                  <span className="muted small">
                    {" "}
                    · {m.likely_visible ? t("movers.bright") : t("movers.faint")}
                    {m.points.length > 1 ? ` · ${t("movers.seenIn", { n: m.points.length })}` : ""}
                    {when ? ` · ${day.format(new Date(when))}` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  aria-pressed={highlight === m.name}
                  onClick={() => {
                    onHighlight(highlight === m.name ? null : m.name);
                    onGoTo(first.index);
                  }}
                >
                  {t("movers.show")}
                  <span className="visually-hidden"> {m.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">
        {tracked.length > 0 && `${t("movers.tracksNote")} `}
        {once > 0 && `${t("movers.onceNote", { n: once })} `}
        {onSwitchToChanges && (
          <button type="button" className="link-button" onClick={onSwitchToChanges}>
            {t("movers.unknownHint")}
          </button>
        )}
      </p>
    </section>
  );
}

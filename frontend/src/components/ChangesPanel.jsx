import { DEFAULT_SPOTS } from "./FrameAnnotations.jsx";
import { useI18n } from "../i18n/I18n.jsx";

const KIND_KEYS = {
  "other visits": "changes.kindOther",
  "same visit": "changes.kindSame",
  all: "changes.kindAll",
};

// Under the picture in "What changed": what the colours mean, what the usual sky was made from,
// and what's left over in this frame - explained (known objects) or not (worth a look).
export default function ChangesPanel({ reference, changes, band, showAll, onShowAll, onMark }) {
  const { t, rich } = useI18n();
  const data = changes?.status === "ready" ? changes.data : null;
  const matched = data ? data.residuals.filter((r) => r.match) : [];
  const unexplained = data ? data.residuals.filter((r) => r.unexplained) : [];
  const onStars = data ? data.residuals.filter((r) => r.on_star).length : 0;
  const kind = t(KIND_KEYS[data?.reference_kind] ?? "changes.kindUsual");
  const made =
    reference.status === "ready" ? ` ${t("changes.madeFrom", { n: reference.framesUsed, passes: reference.passes })}` : "";

  return (
    <div className="changes-panel">
      <div className="legend-row" aria-label={t("changes.key")}>
        <span className="legend-item">
          <span className="legend-swatch swatch-brighter" aria-hidden="true" /> {t("changes.brighter")}
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-fainter" aria-hidden="true" /> {t("changes.fainter")}
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-spot" aria-hidden="true" /> {t("changes.unexplainedKey")}
        </span>
      </div>
      <p className="muted small">{t("changes.explain", { band, kind, made })}</p>
      {changes?.status === "loading" && <p className="muted small">{t("changes.looking")}</p>}
      {changes?.status === "error" && <p className="alert small">{changes.error}</p>}
      {data && (
        <>
          {matched.length > 0 && (
            <p className="small">
              <strong>{t("changes.explained")}</strong> {matched.map((m) => m.match).join(", ")}{" "}
              <span className="muted">{t("changes.explainedNote", { n: matched.length })}</span>
            </p>
          )}
          {unexplained.length === 0 ? (
            <p className="small">{onStars > 0 ? rich("changes.nothingStars", { n: onStars }) : rich("changes.nothing")}</p>
          ) : (
            <div className="small">
              <p>
                {rich("changes.found", {
                  n: unexplained.length,
                  shown: !showAll && unexplained.length > DEFAULT_SPOTS ? t("changes.strongestShown", { n: DEFAULT_SPOTS }) : "",
                })}
              </p>
              <div className="button-row">
                {unexplained.length > DEFAULT_SPOTS && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onShowAll(!showAll)}>
                    {showAll ? t("changes.showStrongest", { n: DEFAULT_SPOTS }) : t("changes.showAll", { n: unexplained.length })}
                  </button>
                )}
                {onMark && unexplained[0] && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onMark(unexplained[0])}>
                    {t("changes.markStrongest")}
                  </button>
                )}
              </div>
            </div>
          )}
          {data.known_error && <p className="muted small">{t("known.unavailable", { error: data.known_error })}</p>}
        </>
      )}
    </div>
  );
}

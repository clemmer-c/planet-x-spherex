import { useI18n } from "../i18n/I18n.jsx";

// Under the picture: the known asteroids, comets and planets inside it at the time of this frame
// (from SkyBoT, IMCCE Paris Observatory), brightest first.
const SHOWN = 6;

export default function KnownObjectsPanel({ known }) {
  const { t } = useI18n();
  if (!known) return null;
  if (known.status === "loading") return <p className="muted small">{t("known.checking")}</p>;
  if (known.status === "error") return <p className="muted small">{t("known.unavailable", { error: known.error })}</p>;

  const objects = known.objects ?? [];
  const visible = objects.filter((o) => o.likely_visible);
  const faint = objects.length - visible.length;
  const kindText = (kind) => {
    const k = `known.kind.${String(kind).toLowerCase().replace(/[^a-z]+/g, "-")}`;
    const out = t(k);
    return out === k ? kind : out;
  };

  return (
    <details className="known-panel" open={visible.length > 0}>
      <summary>
        <span className="field-label">{t("known.title")}</span>{" "}
        <span className="muted small">
          {objects.length === 0 ? t("known.none") : t("known.count", { n: visible.length, faint: faint ? t("known.faint", { n: faint }) : "" })}
        </span>
      </summary>
      {objects.length === 0 ? (
        <p className="muted small">{t("known.noneLong")}</p>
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
                  · {kindText(o.kind)}
                  {o.vmag != null && ` · ${t("known.mag", { m: o.vmag.toFixed(1) })}`}
                  {o.rate_arcsec_per_hour != null && ` · ${t("known.rate", { r: (o.rate_arcsec_per_hour / 6.15).toFixed(1) })}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{t("known.source")}</p>
    </details>
  );
}

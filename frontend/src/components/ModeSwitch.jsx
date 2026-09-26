import { useI18n } from "../i18n/I18n.jsx";

// Segmented control: "Spot on the sky", "Comet or asteroid" or the "Discovery log".
// On the Methods and About pages none of the three is selected.
const MODES = ["spot", "object", "log"];

export default function ModeSwitch({ mode, onChange }) {
  const { t } = useI18n();
  return (
    <div className="mode-switch" role="tablist" aria-label={t("mode.label")} data-tour="modes">
      {MODES.map((m) => (
        <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => onChange(m)}>
          {t(`mode.${m}`)}
        </button>
      ))}
      <span className="mode-switch-thumb" data-mode={mode} hidden={!MODES.includes(mode)} aria-hidden="true" />
    </div>
  );
}

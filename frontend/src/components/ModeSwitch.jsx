// Segmented control: "Spot on the sky" or "Comet or asteroid".
const MODES = [
  { value: "spot", label: "Spot on the sky" },
  { value: "object", label: "Comet or asteroid" },
];

export default function ModeSwitch({ mode, onChange }) {
  return (
    <div className="mode-switch" role="tablist" aria-label="What to look at">
      {MODES.map((m) => (
        <button
          key={m.value}
          type="button"
          role="tab"
          aria-selected={mode === m.value}
          onClick={() => onChange(m.value)}
        >
          {m.label}
        </button>
      ))}
      <span className="mode-switch-thumb" data-mode={mode} aria-hidden="true" />
    </div>
  );
}

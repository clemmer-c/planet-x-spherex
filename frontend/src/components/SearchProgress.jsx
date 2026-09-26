import { useEffect, useState } from "react";
import { formatSeconds, progressFraction, progressStage } from "../lib/progress.js";
import { useI18n } from "../i18n/I18n.jsx";

// A progress bar for waits we can only estimate, like IRSA searches. Shows how long it has been
// and what's typical, and says so plainly when a wait runs long (IRSA is sometimes busy).
//
// label          what we're waiting for
// expectedSeconds how long it usually takes; drives the bar (see lib/progress.js)
// typical        plain-language typical time, e.g. "usually 5–25 s the first time"
// slowNote       shown once the wait runs 50% over
// verySlowNote   shown once it runs 4x over
export default function SearchProgress({ label, expectedSeconds, typical, slowNote, verySlowNote }) {
  const { t } = useI18n();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const id = setInterval(() => setElapsed((performance.now() - start) / 1000), 250);
    return () => clearInterval(id);
  }, []);

  const fraction = progressFraction(elapsed, expectedSeconds);
  const stage = progressStage(elapsed, expectedSeconds);
  const note = stage === "very-slow" ? verySlowNote : stage === "slow" ? slowNote : null;

  return (
    <div className="search-progress">
      <div className="search-progress-top">
        <span className="search-progress-label">{label}</span>
        <span className="muted small">
          {formatSeconds(elapsed)}
          {typical && ` · ${typical}`}
        </span>
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
        aria-valuetext={t("progress.soFar", { time: formatSeconds(elapsed) })}
      >
        <div className="progress-fill" style={{ width: `${(fraction * 100).toFixed(1)}%` }} />
      </div>
      <p className="muted small search-progress-note" aria-live="polite">
        {note}
      </p>
    </div>
  );
}

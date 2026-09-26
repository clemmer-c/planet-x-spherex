import { useI18n } from "../i18n/I18n.jsx";

// Step through frames in time order. Frames are already sorted oldest first by the backend.
export default function TimeSlider({ frames, index, onChange }) {
  const { t, dateFmt } = useI18n();
  if (!frames.length) return null;
  const frame = frames[index];
  const fmt = dateFmt({ year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
  const date = frame.time_start ? fmt.format(new Date(frame.time_start)) : t("player.dateUnknown");
  const fill = frames.length > 1 ? (index / (frames.length - 1)) * 100 : 100;

  return (
    <div className="time-slider">
      <input
        type="range"
        min={0}
        max={frames.length - 1}
        value={index}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={t("slider.frame")}
        aria-valuetext={t("slider.valueText", { i: index + 1, n: frames.length, date })}
        style={{ "--fill": `${fill}%` }}
      />
      <div className="time-slider-meta">
        <span className="frame-count">
          {t("slider.count", { i: index + 1 })} <span className="muted">{t("slider.of", { n: frames.length })}</span>
        </span>
        <span className="frame-date">{date}</span>
      </div>
      <p className="frame-sub muted">
        {frame.planning_period && t("slider.period", { p: frame.planning_period })}
        {frame.group_size > 1 && ` · ${t("slider.group", { n: frame.group_size })}`}
      </p>
    </div>
  );
}

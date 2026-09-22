// Step through frames in time order. Frames are already sorted oldest first by the backend.
const DATE_FMT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

export default function TimeSlider({ frames, index, onChange }) {
  if (!frames.length) return null;
  const frame = frames[index];
  const date = frame.time_start ? DATE_FMT.format(new Date(frame.time_start)) : "date unknown";
  const fill = frames.length > 1 ? (index / (frames.length - 1)) * 100 : 100;

  return (
    <div className="time-slider">
      <input
        type="range"
        min={0}
        max={frames.length - 1}
        value={index}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Frame"
        aria-valuetext={`Frame ${index + 1} of ${frames.length}, ${date}`}
        style={{ "--fill": `${fill}%` }}
      />
      <div className="time-slider-meta">
        <span className="frame-count">
          Frame {index + 1} <span className="muted">of {frames.length}</span>
        </span>
        <span className="frame-date">{date}</span>
      </div>
      <p className="frame-sub muted">
        {frame.planning_period && `Planning period ${frame.planning_period}`}
        {frame.group_size > 1 && ` · best-centered of ${frame.group_size} images in this group`}
      </p>
    </div>
  );
}

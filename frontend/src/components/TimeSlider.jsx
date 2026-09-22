// Step through frames in time order. Frames are already sorted oldest first by the backend.
export default function TimeSlider({ frames, index, onChange }) {
  if (!frames.length) return null;
  const frame = frames[index];
  const date = frame.time_start ? new Date(frame.time_start).toUTCString() : "date unknown";

  return (
    <div className="time-slider">
      <input
        type="range"
        min={0}
        max={frames.length - 1}
        value={index}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Frame"
      />
      <p>
        Frame {index + 1} of {frames.length}: {date}
        {frame.planning_period && ` · planning period ${frame.planning_period}`}
        {frame.group_size > 1 && ` · best-centered of ${frame.group_size} images in this group`}
      </p>
    </div>
  );
}

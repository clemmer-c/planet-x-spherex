import { useMemo } from "react";
import { splitVisits } from "../lib/spectrum.js";
import { useI18n } from "../i18n/I18n.jsx";

// The timeline under the picture: one slider for every frame, drawn as SPHEREx's six-month sky
// passes so you can see when the telescope came back. Each frame is a tick that fills in once
// its picture is downloaded, so you can see how much of the sequence is ready to play.
//
// Keyboard (on the slider): ← → one frame, Home / End first and last, Page Up / Page Down jump
// a whole pass. The pass buttons above do the same with a click.
//
// frames      the sequence, oldest first
// index       frame on screen
// statuses    per frame: "ready" | "error" | "loading" | undefined (from the frame cache)
// onChange(i) go to frame i
export default function Timeline({ frames, index, statuses = [], onChange, extra }) {
  const { t, dateFmt } = useI18n();
  const passes = useMemo(() => {
    const visits = splitVisits(frames, 30);
    let start = 0;
    return visits.map((v) => {
      // splitVisits sorts by time; the frames already are, so indexes run on.
      const p = { start, end: start + v.length - 1, first: v[0], last: v[v.length - 1] };
      start += v.length;
      return p;
    });
  }, [frames]);
  if (!frames.length) return null;

  const frame = frames[index];
  const fmt = dateFmt({ year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
  const month = dateFmt({ month: "short", year: "numeric" });
  const date = frame.time_start ? fmt.format(new Date(frame.time_start)) : t("player.dateUnknown");
  const passNow = passes.findIndex((p) => index >= p.start && index <= p.end);
  const ready = statuses.filter((s) => s === "ready").length;
  // Frames picked for a wavelength channel (lib/channels.js) carry gap_pct.
  const groupKey = Object.hasOwn(frame, "gap_pct") ? "wl.group" : "slider.group";
  const fill = frames.length > 1 ? (index / (frames.length - 1)) * 100 : 100;
  const span = (p) => {
    const a = p.first.time_start ? month.format(new Date(p.first.time_start)) : "?";
    const b = p.last.time_start ? month.format(new Date(p.last.time_start)) : "?";
    return a === b ? a : `${a} – ${b}`;
  };

  const onKeyDown = (e) => {
    if (e.key !== "PageUp" && e.key !== "PageDown") return;
    e.preventDefault();
    const target = e.key === "PageDown" ? passes[passNow + 1] : passes[Math.max(0, index > passes[passNow].start ? passNow : passNow - 1)];
    if (target) onChange(target.start);
  };

  return (
    <div className="timeline">
      {passes.length > 1 && (
        <div className="timeline-passes" role="group" aria-label={t("timeline.passes")}>
          {passes.map((p, i) => (
            <button
              key={p.start}
              type="button"
              className="timeline-pass"
              style={{ flexGrow: p.end - p.start + 1 }}
              aria-current={i === passNow ? "true" : undefined}
              onClick={() => onChange(p.start)}
              title={t("timeline.jumpPass", { n: i + 1, span: span(p) })}
            >
              <span className="timeline-pass-name">{t("timeline.passN", { n: i + 1 })}</span>
              <span className="timeline-pass-span">{span(p)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="timeline-track">
        <div className="timeline-ticks" aria-hidden="true">
          {passes.map((p) => (
            <span key={p.start} className="timeline-segment" style={{ flexGrow: p.end - p.start + 1 }}>
              {frames.slice(p.start, p.end + 1).map((f, k) => {
                const i = p.start + k;
                return <span key={f.obs_id ?? i} className={`tick is-${statuses[i] ?? "waiting"}${i === index ? " is-current" : ""}`} />;
              })}
            </span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={frames.length - 1}
          value={index}
          onChange={(e) => onChange(Number(e.target.value))}
          onKeyDown={onKeyDown}
          aria-label={t("slider.frame")}
          aria-valuetext={t("slider.valueText", { i: index + 1, n: frames.length, date })}
          aria-describedby="timeline-help"
          style={{ "--fill": `${fill}%` }}
        />
      </div>
      <div className="time-slider-meta">
        <span className="frame-count">
          {t("slider.count", { i: index + 1 })} <span className="muted">{t("slider.of", { n: frames.length })}</span>
        </span>
        <span className="frame-date">{date}</span>
      </div>
      <p className="frame-sub muted">
        {[
          passes.length > 1 && passNow >= 0 ? t("timeline.inPass", { n: passNow + 1, of: passes.length }) : null,
          frame.planning_period ? t("slider.period", { p: frame.planning_period }) : null,
          frame.group_size > 1 ? t(groupKey, { n: frame.group_size }) : null,
          extra,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="visually-hidden" id="timeline-help">
        {t("timeline.help")}
      </p>
      {ready < frames.length && (
        <p className="timeline-buffer muted small" aria-live="off">
          {t("timeline.buffered", { ready, n: frames.length })}
        </p>
      )}
    </div>
  );
}

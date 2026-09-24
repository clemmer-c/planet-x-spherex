import { BAND_RANGES, bandRangeLabel, formatHoursSpan, formatMicrons, positionInBand } from "../lib/bands.js";

const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const CHANNEL_NAMES = ["Red", "Green", "Blue"];

// Under the picture: which wavelength of light this frame actually shows.
//
// SPHEREx's bands are ranges, and any one spot is seen in a narrow slice of its band that changes
// from frame to frame (see lib/bands.js). So rather than only saying "band 1", we say which slice
// this spot fell on, measured from the image's own wavelength table.
//
// kind   "grey" or "color" (the renderer key)
// band   the band shown (grey only)
// info   { status: "loading" | "ready" | "error", data } from renderer.info
export default function SpectralReadout({ kind, band, info }) {
  if (kind === "color") return <ColorReadout info={info} />;
  return <GreyReadout band={band} info={info} />;
}

function GreyReadout({ band, info }) {
  const range = BAND_RANGES[band];
  const wave = info?.data?.wavelength_um;
  const width = info?.data?.bandwidth_um;
  const where = positionInBand(band, wave);

  return (
    <div className="spectral-readout">
      <div className="spectral-line">
        <span className="field-label">Wavelength here</span>
        <span className="spectral-value">
          {info?.status === "ready" && wave != null ? (
            <>
              {formatMicrons(wave)}
              {width != null && <span className="muted"> · slice {formatMicrons(width)} wide</span>}
            </>
          ) : info?.status === "error" || (info?.status === "ready" && wave == null) ? (
            <span className="muted">not recorded for this image</span>
          ) : (
            <span className="muted">measuring…</span>
          )}
        </span>
      </div>
      {range && (
        <div className="band-strip" aria-hidden="true">
          <span className="band-strip-end">{range[0].toFixed(2)}</span>
          <span className="band-strip-bar">
            {where != null && <span className="band-strip-marker" style={{ left: `${where * 100}%` }} />}
          </span>
          <span className="band-strip-end">{range[1].toFixed(2)} µm</span>
        </div>
      )}
      <details className="learn-more">
        <summary>Why isn't it the whole band?</summary>
        <p>
          Band {band} covers {bandRangeLabel(band)}, but SPHEREx has no ordinary filters. Each detector sits behind
          a filter whose colour changes steadily from one side to the other, like a rainbow, so each spot on the sky
          is recorded in just one narrow slice of the band. Which slice depends on where the spot landed on the
          detector, so it changes from frame to frame. That is how SPHEREx builds up a 102-colour spectrum of the
          whole sky, and it is also why a star can look slightly brighter or fainter between frames: it is being
          seen at a slightly different wavelength. Movement is the more reliable sign of a real change.
        </p>
      </details>
    </div>
  );
}

function ColorReadout({ info }) {
  const channels = info?.data?.channels;
  const span = formatHoursSpan(info?.data?.span_hours);

  return (
    <div className="spectral-readout">
      <span className="field-label">What each colour shows in this frame</span>
      {!channels ? (
        <p className="muted small">{info?.status === "error" ? "Band details unavailable." : "Measuring…"}</p>
      ) : (
        <ul className="channel-list">
          {channels.map((c, i) => (
            <li key={c.band} className={`channel channel-${i}`}>
              <span className="channel-swatch" aria-hidden="true" />
              <span>
                <strong>{CHANNEL_NAMES[i]}</strong> · band {c.band}
                {c.available ? (
                  <>
                    {" "}
                    at {formatMicrons(c.wavelength_um)}
                    {c.time_start && <span className="muted"> · {DATE_FMT.format(new Date(c.time_start))}</span>}
                  </>
                ) : (
                  <span className="muted"> · no image within a week, filled from the next band</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {span && (
        <p className="muted small">
          These three exposures were taken over {span}, so anything that moved in that time shows in one colour only.
        </p>
      )}
    </div>
  );
}

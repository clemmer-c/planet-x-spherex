import { BAND_RANGES, bandRangeLabel, formatMicrons, positionInBand } from "../lib/bands.js";
import { useI18n } from "../i18n/I18n.jsx";
import { formatSpan } from "../i18n/core.js";

const CHANNEL_KEYS = ["readout.red", "readout.green", "readout.blue"];

// Under the picture: which wavelength of light this frame actually shows.
//
// SPHEREx's bands are ranges, and any one spot is seen in a narrow slice of its band that changes
// from frame to frame (see lib/bands.js). So rather than only saying "band 1", we say which slice
// this spot fell on, measured from the image's own wavelength table.
//
// kind   "grey" or "color" (the renderer key)
// band   the band shown (grey only)
// info   { status: "loading" | "ready" | "error", data } from renderer.info
// wanted  the wavelength channel picked (lib/channels.js channelInfo), when the 102-channel picker
//         is on: the readout then says how close this image came to it
// frame   the frame on screen (its est_um is the estimate used to choose it)
export default function SpectralReadout({ kind, band, info, wanted, frame }) {
  if (kind === "color") return <ColorReadout info={info} />;
  return <GreyReadout band={band} info={info} wanted={wanted} frame={frame} />;
}

function GreyReadout({ band, info, wanted, frame }) {
  const { t } = useI18n();
  const range = BAND_RANGES[band];
  const wave = info?.data?.wavelength_um;
  const width = info?.data?.bandwidth_um;
  const where = positionInBand(band, wave);
  const seen = wave ?? frame?.est_um ?? null;
  const gap = wanted && seen != null ? ((seen - wanted.um) / wanted.um) * 100 : null;
  const wantedWhere = wanted ? positionInBand(band, wanted.um) : null;

  return (
    <div className="spectral-readout">
      {wanted && (
        <p className="wl-gap small">
          {t("wl.asked", { ch: wanted.channel, um: formatMicrons(wanted.um) })}{" "}
          {gap != null &&
            (Math.abs(gap) < 0.5
              ? t("wl.spotOn", { um: formatMicrons(seen) })
              : t("wl.gap", { um: formatMicrons(seen), pct: Math.abs(gap).toFixed(1), dir: gap > 0 ? t("wl.longer") : t("wl.shorter") }))}
          {wave == null && seen != null && <span className="muted"> {t("wl.estimated")}</span>}
        </p>
      )}
      <div className="spectral-line">
        <span className="field-label">{t("readout.wavelengthHere")}</span>
        <span className="spectral-value">
          {info?.status === "ready" && wave != null ? (
            <>
              {formatMicrons(wave)}
              {width != null && <span className="muted"> · {t("readout.slice", { width: formatMicrons(width) })}</span>}
            </>
          ) : info?.status === "error" || (info?.status === "ready" && wave == null) ? (
            <span className="muted">{t("readout.notRecorded")}</span>
          ) : (
            <span className="muted">{t("readout.measuring")}</span>
          )}
        </span>
      </div>
      {range && (
        <div className="band-strip" aria-hidden="true">
          <span className="band-strip-end">{range[0].toFixed(2)}</span>
          <span className="band-strip-bar">
            {wantedWhere != null && <span className="band-strip-wanted" style={{ left: `${wantedWhere * 100}%` }} />}
            {where != null && <span className="band-strip-marker" style={{ left: `${where * 100}%` }} />}
          </span>
          <span className="band-strip-end">{range[1].toFixed(2)} µm</span>
        </div>
      )}
      <details className="learn-more">
        <summary>{t("readout.whyTitle")}</summary>
        <p>{t("readout.why", { band, range: bandRangeLabel(band) })}</p>
      </details>
    </div>
  );
}

function ColorReadout({ info }) {
  const { t, dateFmt } = useI18n();
  const channels = info?.data?.channels;
  const span = info?.data?.span_hours != null ? formatSpan(t, info.data.span_hours) : null;
  const day = dateFmt({ month: "short", day: "numeric" });

  return (
    <div className="spectral-readout">
      <span className="field-label">{t("readout.colourTitle")}</span>
      {!channels ? (
        <p className="muted small">{info?.status === "error" ? t("readout.bandsUnavailable") : t("readout.measuringCap")}</p>
      ) : (
        <ul className="channel-list">
          {channels.map((c, i) => (
            <li key={c.band} className={`channel channel-${i}`}>
              <span className="channel-swatch" aria-hidden="true" />
              <span>
                <strong>{t(CHANNEL_KEYS[i])}</strong> · {t("player.bandN", { band: c.band })}
                {c.available ? (
                  <>
                    {" "}
                    {t("readout.at", { wl: formatMicrons(c.wavelength_um) })}
                    {c.time_start && <span className="muted"> · {day.format(new Date(c.time_start))}</span>}
                  </>
                ) : (
                  <span className="muted"> · {t("readout.missingBand")}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {span && (
        <p className="muted small">{t("readout.span", { span })}</p>
      )}
    </div>
  );
}

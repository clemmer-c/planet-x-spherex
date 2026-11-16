import { BAND_RANGES } from "../lib/bands.js";
import { CHANNEL_COUNT, channelForWavelength, channelInfo, wavelengthColor } from "../lib/channels.js";
import { useI18n } from "../i18n/I18n.jsx";

// "What are the 102 colours?" A picture of SPHEREx's wavelength range next to what our eyes see,
// with its six bands, its 102 channels, and what shows up where. When onPick is given (the
// wavelength picker is on), each "what shows up" item jumps to that wavelength.

// Places in the spectrum worth knowing, micrometres. Text in the translation files (legend.<id>.*).
export const LEGEND_FEATURES = [
  { id: "stars", um: 1.0 },
  { id: "dwarfs", um: 1.6 },
  { id: "kband", um: 2.2 },
  { id: "ice", um: 3.05 },
  { id: "pah", um: 3.3 },
  { id: "co2", um: 4.27 },
  { id: "co", um: 4.65 },
];

const LO = 0.38; // left edge of the drawing: violet light
const HI = 5.1;
const x = (um) => (Math.log(um / LO) / Math.log(HI / LO)) * 100;

export default function BandLegend({ onPick, channel, compact = false }) {
  const { t } = useI18n();
  const current = channel ? channelInfo(channel) : null;
  return (
    <div className={`band-legend${compact ? " is-compact" : ""}`}>
      <svg className="band-legend-chart" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="legend-visible" x1="0" x2="1">
            <stop offset="0" stopColor="#7a3cff" />
            <stop offset="0.25" stopColor="#2f6bff" />
            <stop offset="0.45" stopColor="#2ad46b" />
            <stop offset="0.65" stopColor="#f7e13c" />
            <stop offset="0.85" stopColor="#ff8a2a" />
            <stop offset="1" stopColor="#e52b2b" />
          </linearGradient>
        </defs>
        <rect x={x(0.38)} y="6" width={x(0.7) - x(0.38)} height="8" fill="url(#legend-visible)" rx="1" />
        {Object.entries(BAND_RANGES).map(([band, [lo, hi]]) => (
          <g key={band}>
            <rect className="legend-band" x={x(lo)} y="6" width={x(hi) - x(lo) - 0.3} height="8" fill={wavelengthColor(Math.sqrt(lo * hi))} rx="0.6" />
          </g>
        ))}
        {[...Array(CHANNEL_COUNT).keys()].map((i) => {
          const c = channelInfo(i + 1);
          return <line key={i} className="legend-channel" x1={x(c.lo)} x2={x(c.lo)} y1="15.5" y2="18" />;
        })}
        {current && <rect className="legend-current" x={x(current.lo)} y="4.5" width={Math.max(0.6, x(current.hi) - x(current.lo))} height="14.5" />}
        {LEGEND_FEATURES.map((f) => (
          <line key={f.id} className="legend-feature" x1={x(f.um)} x2={x(f.um)} y1="20" y2="24" />
        ))}
      </svg>
      <div className="band-legend-labels" aria-hidden="true">
        <span style={{ left: `${x(0.53)}%` }}>{t("legend.eyes")}</span>
        {Object.keys(BAND_RANGES).map((band) => {
          const [lo, hi] = BAND_RANGES[band];
          return (
            <span key={band} className="legend-band-label" style={{ left: `${x(Math.sqrt(lo * hi))}%` }}>
              {band}
            </span>
          );
        })}
      </div>
      <div className="band-legend-axis muted small" aria-hidden="true">
        {[0.5, 1, 2, 3, 4, 5].map((um) => (
          <span key={um} style={{ left: `${x(um)}%` }}>
            {um} µm
          </span>
        ))}
      </div>
      <p className="small">{t("legend.intro")}</p>
      {!compact && (
        <ul className="band-legend-features">
          {LEGEND_FEATURES.map((f) => (
            <li key={f.id}>
              <span className="legend-swatch" style={{ background: wavelengthColor(f.um) }} aria-hidden="true" />
              {onPick ? (
                <button type="button" className="link-button" onClick={() => onPick(channelForWavelength(f.um))}>
                  <strong>{t(`legend.${f.id}.name`)}</strong> · {f.um} µm
                </button>
              ) : (
                <strong>
                  {t(`legend.${f.id}.name`)} · {f.um} µm
                </strong>
              )}
              <span className="muted">{t(`legend.${f.id}.text`)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

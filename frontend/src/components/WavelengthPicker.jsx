import { useEffect, useRef, useState } from "react";
import InfoTip from "./InfoTip.jsx";
import { BAND_RANGES, formatMicrons } from "../lib/bands.js";
import { CHANNEL_COUNT, CHANNELS_PER_BAND, channelForWavelength, channelInfo, spectrumGradient } from "../lib/channels.js";
import { LEGEND_FEATURES } from "./BandLegend.jsx";
import { useI18n } from "../i18n/I18n.jsx";

const GRADIENT = spectrumGradient();
const COMMIT_MS = 350;

// Pick one of SPHEREx's 102 wavelength channels. The slider moves freely; the pictures follow
// once it rests for a moment, so dragging across the range doesn't send a request per channel.
export default function WavelengthPicker({ channel, onChange }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(channel);
  const timer = useRef(null);
  useEffect(() => setDraft(channel), [channel]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const set = (ch, now = false) => {
    setDraft(ch);
    clearTimeout(timer.current);
    if (now) onChange(ch);
    else timer.current = setTimeout(() => onChange(ch), COMMIT_MS);
  };

  const info = channelInfo(draft);
  const near = LEGEND_FEATURES.find((f) => f.um >= info.lo * 0.985 && f.um <= info.hi * 1.015);
  const pos = ((draft - 1) / (CHANNEL_COUNT - 1)) * 100;

  return (
    <div className="wl-picker">
      <div className="wl-head">
        <label className="field-label" htmlFor="wl-range">
          {t("wl.label")}
        </label>
        <InfoTip label={t("wl.infoLabel")}>{t("wl.info")}</InfoTip>
        <output className="wl-value" htmlFor="wl-range" aria-live="polite">
          {t("wl.value", { ch: draft, um: formatMicrons(info.um), band: info.band })}
        </output>
      </div>
      <div className="wl-track" style={{ "--pos": `${pos}%` }}>
        <div className="wl-strip" style={{ background: GRADIENT }} aria-hidden="true">
          {Object.keys(BAND_RANGES).map((b) => (
            <span key={b} className="wl-band" style={{ width: `${(CHANNELS_PER_BAND / CHANNEL_COUNT) * 100}%` }}>
              {t("wl.bandShort", { band: b })}
            </span>
          ))}
        </div>
        <input
          id="wl-range"
          type="range"
          min={1}
          max={CHANNEL_COUNT}
          step={1}
          value={draft}
          onChange={(e) => set(Number(e.target.value))}
          onPointerUp={(e) => set(Number(e.currentTarget.value), true)}
          onKeyUp={(e) => e.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(e.key) ? set(Number(e.currentTarget.value), true) : null}
          aria-valuetext={t("wl.valueText", { ch: draft, um: info.um.toFixed(2), band: info.band })}
        />
      </div>
      <p className="muted small wl-note">
        {near ? <strong>{t(`legend.${near.id}.name`)}. </strong> : null}
        {t("wl.note", { lo: formatMicrons(info.lo), hi: formatMicrons(info.hi) })}
      </p>
      <div className="wl-quick" role="group" aria-label={t("wl.quick")}>
        {LEGEND_FEATURES.filter((f) => ["stars", "kband", "ice", "co2"].includes(f.id)).map((f) => {
          const ch = channelForWavelength(f.um);
          return (
            <button key={f.id} type="button" className="chip" aria-pressed={draft === ch} onClick={() => set(ch, true)}>
              {t(`legend.${f.id}.name`)} · {f.um} µm
            </button>
          );
        })}
      </div>
    </div>
  );
}


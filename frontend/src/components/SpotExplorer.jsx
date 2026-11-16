import { useCallback, useEffect, useMemo, useRef } from "react";
import FramePlayer from "./FramePlayer.jsx";
import SearchBar from "./SearchBar.jsx";
import CosmicRayHint from "./CosmicRayHint.jsx";
import SearchProgress from "./SearchProgress.jsx";
import useFrames from "../hooks/useFrames.js";
import { formatRaDec } from "../lib/coords.js";
import { rendererFor } from "../lib/renderers.js";
import featuredSpots from "../data/featuredSpots.js";
import { fetchFrames } from "../api/client.js";
import { SPECTRUM_SIZE_DEG, planSpotSpectrum } from "../lib/spectrum.js";
import { channelInfo } from "../lib/channels.js";
import { useI18n } from "../i18n/I18n.jsx";

// "Spot on the sky" mode: every SPHEREx image of one fixed position, in time order.
//
// target: { ra, dec, label, featuredId? }. A featured spot (data/featuredSpots.js) also picks the
// band, the starting view, whether the brightness chart opens, and markers for the sky map.
// boot: { frame, view } from a shared link, used for the target the page opened on.
// channel: the wavelength channel (1-102) when band is "wl" (the 102-channel picker).
export default function SpotExplorer({ target, onTarget, aladin, band, setBand, channel, group, size, onFootprints, onMarkers, active, boot }) {
  const { t, pick, rich } = useI18n();
  const { frames, totalFrames, loading, error } = useFrames(target, band, group, channel);
  const wanted = useMemo(() => (band === "wl" && channel ? channelInfo(channel) : null), [band, channel]);
  const centerFor = useCallback(() => ({ ra: target.ra, dec: target.dec, size }), [target, size]);
  const renderer = useMemo(() => rendererFor(band), [band]);
  const preset = featuredSpots.find((f) => f.id === target?.featuredId) ?? null;
  const flagContext = useMemo(() => ({ mode: "spot", targetLabel: target?.label ?? null }), [target]);
  const bootTarget = useRef(target);
  const fromLink = boot && target === bootTarget.current ? boot : null;

  // Spectrum: images of this spot from all six bands, spread across each band's wavelengths.
  const spectrum = useMemo(() => {
    if (!target) return null;
    const where = { ra: target.ra, dec: target.dec };
    const center = { ...where, size: SPECTRUM_SIZE_DEG };
    // Kept stable per target (not per language), so switching language keeps a measured spectrum.
    return {
      kind: "spot",
      planner: async ({ perBand, signal }) => {
        const r = await fetchFrames({ ...where, group: "all" }, { signal });
        return { jobs: planSpotSpectrum(r.frames, where, perBand).map((frame) => ({ frame, target: where, center })) };
      },
    };
  }, [target]);

  function pickFeatured(f) {
    setBand?.(f.band);
    onTarget({ ...f.target, featuredId: f.id });
  }

  const markers = useMemo(
    () =>
      preset
        ? preset.markers.map((m, i) => ({ ...m, label: pick(`spot.${preset.id}.marker${i}`, m.label) }))
        : target?.markers ?? [],
    [preset, target, pick],
  );
  useEffect(() => {
    onMarkers?.(markers);
  }, [markers, onMarkers]);

  // Outline every image on the sky map, the way IRSA's viewer shows its coverage.
  useEffect(() => {
    onFootprints?.(frames.map((f) => f.footprint).filter(Boolean));
  }, [frames, onFootprints]);

  return (
    <div className="explorer spot-explorer">
      <SearchBar aladin={aladin} onTarget={onTarget} />

      <div className="featured" role="group" aria-label={t("spot.featured")}>
        <p className="field-label">{t("spot.featured")}</p>
        <ul>
          {featuredSpots.map((f, i) => (
            <li key={f.id} className="reveal" style={{ "--delay": `${200 + i * 60}ms` }}>
              <button
                type="button"
                className="feature-chip"
                aria-pressed={preset?.id === f.id}
                onClick={() => pickFeatured(f)}
                title={pick(`spot.${f.id}.blurb`, f.blurb)}
              >
                <span className="feature-name">{f.label}</span>
                <span className="feature-kind">{pick(`spot.${f.id}.kind`, f.kind)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {!target && (
        <div className="empty-state">
          <h2>{t("spot.emptyTitle")}</h2>
          <p>{rich("spot.emptyText")}</p>
        </div>
      )}

      {target && (
        <div className="result-heading" key={`${target.ra},${target.dec}`}>
          <h2>{target.label || t("spot.selected")}</h2>
          {preset && <p className="blurb">{pick(`spot.${preset.id}.blurb`, preset.blurb)}</p>}
          <p className="muted">
            {formatRaDec(target)}
            {!loading && !error && frames.length > 0 && ` · ${t("spot.showing", { n: frames.length, total: totalFrames })}`}
            {wanted && !loading && ` · ${t("wl.showingNote", { um: wanted.um.toFixed(2), band: wanted.band })}`}
          </p>
        </div>
      )}

      {loading && (
        <SearchProgress
          label={t("spot.searching")}
          expectedSeconds={3}
          typical={t("spot.searchTypical")}
          slowNote={t("spot.searchSlow")}
          verySlowNote={t("spot.searchVerySlow")}
        />
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {target && !loading && !error && frames.length === 0 && <p className="muted">{t("spot.noImages")}</p>}
      {target && frames.length > 0 && (
        <FramePlayer
          key={`${size}-${target.featuredId ?? ""}`}
          frames={frames}
          centerFor={centerFor}
          renderer={renderer}
          alignable
          wanted={wanted}
          initialView={fromLink?.view ?? preset?.view ?? "picture"}
          initialFrameKey={fromLink?.frame ?? null}
          lightCurveOpen={Boolean(preset?.lightCurve)}
          flagContext={flagContext}
          subject={t("subject.centre")}
          spectrum={spectrum && { ...spectrum, subject: t("subject.centre") }}
          active={active}
          title={target.label || formatRaDec(target)}
          label={target.label || "spot"}
        />
      )}
      {target && frames.length > 0 && band === "color" && <ColorHint />}
      {target && frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

// Short on screen, with the full explanation one click away. Shared with ObjectExplorer.
export function ColorHint() {
  const { t, rich: richText } = useI18n();
  return (
    <div className="muted small hint color-hint">
      <p>{richText("color.short")}</p>
      <details className="learn-more">
        <summary>{t("common.learnMore")}</summary>
        <p>{t("color.long")}</p>
      </details>
    </div>
  );
}

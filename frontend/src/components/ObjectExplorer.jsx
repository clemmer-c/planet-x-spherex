import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FramePlayer from "./FramePlayer.jsx";
import ObjectSearch from "./ObjectSearch.jsx";
import CosmicRayHint from "./CosmicRayHint.jsx";
import SearchProgress from "./SearchProgress.jsx";
import { ColorHint } from "./SpotExplorer.jsx";
import useObjectTrack, { trackKey } from "../hooks/useObjectTrack.js";
import { rendererFor } from "../lib/renderers.js";
import { fetchObjectTrack } from "../api/client.js";
import { SPECTRUM_SIZE_DEG, planObjectSpectrum } from "../lib/spectrum.js";
import { channelInfo } from "../lib/channels.js";
import featured from "../data/featured.js";
import { writeUrl } from "../lib/urlState.js";
import { useI18n } from "../i18n/I18n.jsx";
import { formatSpan } from "../i18n/core.js";
import { MAX_OFFSET_DEG, closestFrameIndex, describeMotion, fixedSkyFrames, projectToImage } from "../lib/tracking.js";

const CENTER = { x: 0.5, y: 0.5 };

// "Comet or asteroid" mode.
//
// follow: one frame per group (period/pass/all), each centered on where the object was
// fixed:  every frame in which the object stays inside one fixed patch of sky, so you watch it
//         move past the stars. The patch is centered on the object in the frame you were looking
//         at when you switched (or the featured object's chosen date).
//
// boot: what a shared link asked for ({ obj, naif, featured, oview, at, frame, view }).
// demo: the landing demo is on: open 3I/ATLAS and play it.
export const DEMO_ID = "3i-atlas";

// channel: the wavelength channel (1-102) when band is "wl". The follow view then shows, per
// visit, the image nearest that wavelength; the fixed view keeps every image of that band.
export default function ObjectExplorer({ band, setBand, channel, group, size, onSkyChange, onFootprints, active, boot, demo, onPlayingChange, onPicture }) {
  const { t, pick } = useI18n();
  const [query, setQuery] = useState(null);
  const [preset, setPreset] = useState(null);
  const [focus, setFocus] = useState(null); // date the fixed view starts on
  const [view, setView] = useState("follow");
  const [fromLink, setFromLink] = useState(null); // { frame, view } for the player, from a shared link
  const [current, setCurrent] = useState(null); // frame on screen
  // Fixed view center: { ra, dec, time, key }. `key` ties it to one object and band, so an anchor
  // left over from a previous search is ignored instead of pointing at empty sky.
  const [anchorState, setAnchor] = useState(null);

  const wanted = useMemo(() => (band === "wl" && channel ? channelInfo(channel) : null), [band, channel]);
  const allBand = wanted ? wanted.band : band;
  const follow = useObjectTrack(query, band, group, channel);
  const all = useObjectTrack(view === "fixed" ? query : null, allBand, "all");
  const anchorKey = trackKey(query, allBand, "all");
  const anchor = anchorState?.key === anchorKey ? anchorState : null;

  function search(q, featuredEntry = null, options = {}) {
    setQuery(q);
    setPreset(featuredEntry);
    setAnchor(null);
    setCurrent(null);
    setFocus(options.at ?? featuredEntry?.focus ?? null);
    setFromLink(options.player ?? null);
    if (featuredEntry && !options.keepBand) setBand(featuredEntry.band);
    setView(options.view ?? featuredEntry?.view ?? "follow");
  }

  // A shared link: open the object, view and date it names (once, on the first render).
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || !boot) return;
    booted.current = true;
    const entry = featured.find((f) => f.id === boot.featured) ?? null;
    const q = boot.naif != null ? { naif_id: boot.naif } : boot.obj ? { name: boot.obj } : entry?.query;
    if (!q) return;
    search(q, entry, {
      view: boot.oview,
      at: boot.at,
      keepBand: true, // the link's band is already set by App
      player: { frame: boot.frame, view: boot.view },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot]);

  // The landing demo: 3I/ATLAS crossing the stars.
  useEffect(() => {
    if (!demo || preset?.id === DEMO_ID) return;
    const entry = featured.find((f) => f.id === DEMO_ID);
    if (entry) search(entry.query, entry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  function switchView(next) {
    if (next === view) return;
    setFromLink(null);
    if (next === "fixed" && current?.object_ra != null) {
      setAnchor({ ra: current.object_ra, dec: current.object_dec, time: current.time_start, key: anchorKey });
    }
    setView(next);
  }

  // Fixed view with no anchor yet (featured object, or band change): anchor on the frame
  // closest to the featured date, else the first frame.
  useEffect(() => {
    if (view !== "fixed" || anchor || !all.frames.length) return;
    // Only anchor on frames where the object is well inside the detector, so the anchor frame
    // itself is part of the fixed view.
    const usable = all.frames.filter((fr) => fr.offset_deg == null || fr.offset_deg < MAX_OFFSET_DEG);
    const pool = usable.length ? usable : all.frames;
    const f = pool[closestFrameIndex(pool, focus)];
    setAnchor({ ra: f.object_ra, dec: f.object_dec, time: f.time_start, key: anchorKey });
  }, [view, anchor, all.frames, focus, anchorKey]);

  const fixedFrames = useMemo(
    () => (anchor ? fixedSkyFrames(all.frames, anchor, size) : []),
    [all.frames, anchor, size],
  );

  const followCenter = useCallback((f) => ({ ra: f.object_ra, dec: f.object_dec, size }), [size]);
  const followMarker = useCallback(() => CENTER, []);
  const fixedCenter = useCallback(() => ({ ra: anchor.ra, dec: anchor.dec, size }), [anchor, size]);
  const fixedMarker = useCallback(
    (f) => projectToImage(f.object_ra, f.object_dec, anchor.ra, anchor.dec, size),
    [anchor, size],
  );

  const frames = view === "fixed" ? fixedFrames : follow.frames;
  const objectTarget = useCallback((f) => ({ ra: f.object_ra, dec: f.object_dec }), []);
  // In the follow view every frame is centred on a different patch of sky, so there's no single
  // "usual sky" to compare against.
  const changesAvailable = useMemo(
    () =>
      view === "fixed"
        ? { ok: true }
        : { ok: false },
    [view],
  );
  const flagContext = useMemo(() => ({ mode: "object", targetLabel: follow.object?.name ?? null }), [follow.object]);
  const renderer = useMemo(() => rendererFor(band), [band]);
  // Spectrum: the object's images in all six bands from one visit (a few weeks), measured at its
  // predicted position. One MOST search serves every band, so this reuses the cached search.
  const spectrum = useMemo(() => {
    if (!query) return null;
    return {
      kind: "object",
      planner: async ({ perBand, mjd, signal }) => {
        const r = await fetchObjectTrack(query, { group: "all" }, { signal });
        const usable = r.frames.filter((f) => f.object_ra != null && (f.offset_deg == null || f.offset_deg < MAX_OFFSET_DEG));
        const { frames: chosen, visit } = planObjectSpectrum(usable, mjd ?? usable[0]?.mjd_start, perBand);
        return {
          visit,
          jobs: chosen.map((frame) => {
            const where = { ra: frame.object_ra, dec: frame.object_dec };
            return { frame, target: where, center: { ...where, size: SPECTRUM_SIZE_DEG } };
          }),
        };
      },
    };
  }, [query]);

  // Keep the object, view and date in the address bar while this mode is on screen.
  useEffect(() => {
    if (!active) return;
    writeUrl({
      obj: query?.naif_id == null ? query?.name ?? null : null,
      naif: query?.naif_id ?? null,
      featured: preset?.id ?? null,
      oview: query ? view : null,
      at: query && view === "fixed" ? anchor?.time ?? null : null,
    });
  }, [active, query, preset, view, anchor]);
  const initialIndex = useMemo(() => {
    if (view === "fixed") return anchor ? closestFrameIndex(fixedFrames, anchor.time) : 0;
    // Coming back from the fixed view: stay near the same date. Otherwise the featured date, or the start.
    return closestFrameIndex(follow.frames, anchor?.time ?? (preset?.view === "follow" ? preset.focus : null));
  }, [view, anchor, fixedFrames, follow.frames, preset]);

  // Keep the sky map in step: the object's track, and where it is in the frame on screen.
  useEffect(() => {
    if (!follow.frames.length) {
      onSkyChange(null);
      return;
    }
    onSkyChange({
      path: follow.frames.map((f) => ({ ra: f.object_ra, dec: f.object_dec })),
      current: current ? { ra: current.object_ra, dec: current.object_dec } : null,
    });
  }, [follow.frames, current, onSkyChange]);

  // Outline the image being shown, so the sky map says which SPHEREx frame you're looking at.
  useEffect(() => {
    onFootprints?.(current?.footprint ? [current.footprint] : []);
  }, [current, onFootprints]);

  const loading = follow.loading || (view === "fixed" && (all.loading || (!anchor && !all.error)));
  const error = follow.error || (view === "fixed" ? all.error : null);

  const details = (frame, i) => {
    const prev = i > 0 ? frames[i - 1] : null;
    const motion = view === "fixed" ? describeMotion(prev, frame) : null;
    return (
      <dl className="object-details">
        {frame.sun_distance_au != null && (
          <>
            <dt>{t("object.sunDistance")}</dt>
            <dd>{t("object.au", { d: frame.sun_distance_au.toFixed(2) })}</dd>
          </>
        )}
        {frame.earth_distance_au != null && (
          <>
            <dt>{t("object.earthDistance")}</dt>
            <dd>
              {t("object.au", { d: frame.earth_distance_au.toFixed(2) })}
              <span className="muted"> · {t("object.lightTime", { m: ((frame.earth_distance_au * 499) / 60).toFixed(0) })}</span>
            </dd>
          </>
        )}
        {frame.predicted_vmag != null && (
          <>
            <dt>{t("object.predicted")}</dt>
            <dd>
              {t("known.mag", { m: frame.predicted_vmag.toFixed(1) })}
              <span className="muted"> · {t("object.visibleLight")}</span>
            </dd>
          </>
        )}
        {motion && (
          <>
            <dt>{t("object.moved")}</dt>
            <dd>{t("object.movedValue", { px: motion.pixels.toFixed(1), arcsec: motion.arcsec.toFixed(0), time: formatSpan(t, motion.hours) })}</dd>
          </>
        )}
      </dl>
    );
  };

  return (
    <div className="explorer object-explorer">
      <ObjectSearch onSearch={search} matches={follow.matches} activeId={preset?.id} />

      {!query && (
        <div className="empty-state">
          <h2>{t("object.emptyTitle")}</h2>
          <p>{t("object.emptyText")}</p>
        </div>
      )}

      {query && (
        <fieldset className="segmented view-toggle">
          <legend className="field-label">{t("object.view")}</legend>
          <label>
            <input type="radio" name="view" checked={view === "follow"} onChange={() => switchView("follow")} />
            <span>{t("object.follow")}</span>
          </label>
          <label>
            <input type="radio" name="view" checked={view === "fixed"} onChange={() => switchView("fixed")} />
            <span>{t("object.fixed")}</span>
          </label>
        </fieldset>
      )}

      {follow.object && (
        <div className="result-heading object-heading" key={follow.object.name}>
          <h2>{follow.object.name}</h2>
          {preset?.blurb && <p className="blurb">{pick(`featured.${preset.id}.blurb`, preset.blurb)}</p>}
          {preset && band !== "color" && band !== "wl" && <p className="muted small">{t("object.openedIn", { band: preset.band })}</p>}
          {wanted && view === "fixed" && <p className="muted small">{t("wl.fixedNote", { band: wanted.band })}</p>}
          <p className="muted">
            {view === "follow"
              ? t("object.followNote", { n: follow.frames.length, total: follow.totalFrames })
              : t("object.fixedNote", { n: fixedFrames.length })}
          </p>
        </div>
      )}

      {loading && (
        <SearchProgress
          label={t("object.searching")}
          expectedSeconds={20}
          typical={t("object.searchTypical")}
          slowNote={t("object.searchSlow")}
          verySlowNote={t("object.searchVerySlow")}
        />
      )}
      {error && !follow.matches && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && follow.object && follow.frames.length === 0 && (
        <p className="muted">{t("object.noImages")}</p>
      )}

      {!loading && frames.length > 0 && (
        <FramePlayer
          key={`${view}-${size}`}
          frames={frames}
          centerFor={view === "fixed" ? fixedCenter : followCenter}
          targetFor={objectTarget}
          markerFor={view === "fixed" ? fixedMarker : followMarker}
          initialIndex={initialIndex}
          onIndexChange={setCurrent}
          details={details}
          renderer={renderer}
          alignable={view === "fixed"}
          wanted={wanted}
          changesAvailable={changesAvailable}
          flagContext={flagContext}
          subject={t("subject.object")}
          spectrum={spectrum && { ...spectrum, subject: t("subject.object") }}
          active={active}
          initialView={fromLink?.view ?? "picture"}
          initialFrameKey={fromLink?.frame ?? null}
          autoPlay={Boolean(demo) && preset?.id === DEMO_ID}
          onPlayingChange={onPlayingChange}
          onPicture={demo && preset?.id === DEMO_ID ? onPicture : undefined}
          title={preset?.label ?? follow.object?.name}
          label={preset?.label ?? follow.object?.name}
        />
      )}
      {!loading && frames.length > 0 && band === "color" && <ColorHint />}
      {view === "fixed" && !loading && current && anchor && current.time_start !== anchor.time && (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() =>
            setAnchor({ ra: current.object_ra, dec: current.object_dec, time: current.time_start, key: anchorKey })
          }
        >
          {t("object.centerHere")}
        </button>
      )}
      {view === "fixed" && !loading && anchor && fixedFrames.length <= 1 && (
        <p className="muted">{fixedFrames.length === 0 ? t("object.noneFixed") : t("object.oneFixed")}</p>
      )}
      {!loading && frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

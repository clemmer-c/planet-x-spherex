import { useCallback, useEffect, useMemo, useState } from "react";
import FramePlayer from "./FramePlayer.jsx";
import ObjectSearch from "./ObjectSearch.jsx";
import CosmicRayHint from "./CosmicRayHint.jsx";
import SearchProgress from "./SearchProgress.jsx";
import { ColorHint } from "./SpotExplorer.jsx";
import useObjectTrack, { trackKey } from "../hooks/useObjectTrack.js";
import { rendererFor } from "../lib/renderers.js";
import { MAX_OFFSET_DEG, closestFrameIndex, describeMotion, fixedSkyFrames, projectToImage } from "../lib/tracking.js";

const CENTER = { x: 0.5, y: 0.5 };

// "Comet or asteroid" mode.
//
// follow: one frame per group (period/pass/all), each centered on where the object was
// fixed:  every frame in which the object stays inside one fixed patch of sky, so you watch it
//         move past the stars. The patch is centered on the object in the frame you were looking
//         at when you switched (or the featured object's chosen date).
export default function ObjectExplorer({ band, setBand, group, size, onSkyChange, onFootprints }) {
  const [query, setQuery] = useState(null);
  const [preset, setPreset] = useState(null);
  const [view, setView] = useState("follow");
  const [current, setCurrent] = useState(null); // frame on screen
  // Fixed view center: { ra, dec, time, key }. `key` ties it to one object and band, so an anchor
  // left over from a previous search is ignored instead of pointing at empty sky.
  const [anchorState, setAnchor] = useState(null);

  const follow = useObjectTrack(query, band, group);
  const all = useObjectTrack(view === "fixed" ? query : null, band, "all");
  const anchorKey = trackKey(query, band, "all");
  const anchor = anchorState?.key === anchorKey ? anchorState : null;

  function search(q, featuredEntry = null) {
    setQuery(q);
    setPreset(featuredEntry);
    setAnchor(null);
    setCurrent(null);
    if (featuredEntry) {
      setBand(featuredEntry.band);
      setView(featuredEntry.view);
    } else {
      setView("follow");
    }
  }

  function switchView(next) {
    if (next === view) return;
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
    const f = pool[closestFrameIndex(pool, preset?.focus)];
    setAnchor({ ra: f.object_ra, dec: f.object_dec, time: f.time_start, key: anchorKey });
  }, [view, anchor, all.frames, preset, anchorKey]);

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
        : { ok: false, reason: "\u201cWhat changed\u201d compares one patch of sky over time: switch the view to \u201cFixed patch of sky\u201d to use it." },
    [view],
  );
  const flagContext = useMemo(() => ({ mode: "object", targetLabel: follow.object?.name ?? null }), [follow.object]);
  const renderer = useMemo(() => rendererFor(band), [band]);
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
            <dt>Distance from the Sun</dt>
            <dd>{frame.sun_distance_au.toFixed(2)} AU</dd>
          </>
        )}
        {frame.earth_distance_au != null && (
          <>
            <dt>Distance from Earth</dt>
            <dd>
              {frame.earth_distance_au.toFixed(2)} AU
              <span className="muted"> · light takes {((frame.earth_distance_au * 499) / 60).toFixed(0)} min</span>
            </dd>
          </>
        )}
        {frame.predicted_vmag != null && (
          <>
            <dt>Predicted brightness</dt>
            <dd>
              magnitude {frame.predicted_vmag.toFixed(1)}
              <span className="muted"> · visible light</span>
            </dd>
          </>
        )}
        {motion && (
          <>
            <dt>Moved since last frame</dt>
            <dd>
              {motion.pixels.toFixed(1)} pixels ({motion.arcsec.toFixed(0)}″) in {formatHours(motion.hours)}
            </dd>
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
          <h2>Follow something that moves</h2>
          <p>
            Search for a comet, asteroid or planet, or start with one of the featured objects. SPHEREx images are
            lined up in time so you can watch it travel across the stars.
          </p>
        </div>
      )}

      {query && (
        <fieldset className="segmented view-toggle">
          <legend className="field-label">View</legend>
          <label>
            <input type="radio" name="view" checked={view === "follow"} onChange={() => switchView("follow")} />
            <span>Follow the object</span>
          </label>
          <label>
            <input type="radio" name="view" checked={view === "fixed"} onChange={() => switchView("fixed")} />
            <span>Fixed patch of sky</span>
          </label>
        </fieldset>
      )}

      {follow.object && (
        <div className="result-heading object-heading" key={follow.object.name}>
          <h2>{follow.object.name}</h2>
          {preset?.blurb && <p className="blurb">{preset.blurb}</p>}
          {preset && band !== "color" && (
            <p className="muted small">
              Opened in band {preset.band}, where this one is easiest to see. Switch to Colour above at any time.
            </p>
          )}
          <p className="muted">
            {view === "follow"
              ? `The object stays in the ring while the stars behind it change. Showing ${follow.frames.length} of ${follow.totalFrames} images in this band.`
              : `The stars stay put and the ring marks the object. ${fixedFrames.length} images keep it in this patch of sky.`}
          </p>
        </div>
      )}

      {loading && (
        <SearchProgress
          label="Asking IRSA where this object was during every SPHEREx exposure…"
          expectedSeconds={20}
          typical="usually 5–25 s the first time, instant once cached"
          slowNote="This one is taking a while: IRSA works out the object's orbit and checks every SPHEREx exposure. Still working…"
          verySlowNote="IRSA's moving-object service is busy right now. The search will keep going for up to three minutes. The featured objects above are usually ready straight away."
        />
      )}
      {error && !follow.matches && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && follow.object && follow.frames.length === 0 && (
        <p className="muted">SPHEREx hasn't released any images of this object in this band yet. Try another band.</p>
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
          changesAvailable={changesAvailable}
          flagContext={flagContext}
          subject="the object's predicted position"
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
          Center the view here
        </button>
      )}
      {view === "fixed" && !loading && anchor && fixedFrames.length <= 1 && (
        <p className="muted">
          {fixedFrames.length === 0 ? "No images" : "Only one image"} keep the object in this patch of sky. Pick
          another frame in the follow view and switch back, or try another band.
        </p>
      )}
      {!loading && frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

function formatHours(h) {
  if (h < 1) return `${Math.round(h * 60)} minutes`;
  if (h < 48) return `${h.toFixed(1)} hours`;
  return `${(h / 24).toFixed(1)} days`;
}

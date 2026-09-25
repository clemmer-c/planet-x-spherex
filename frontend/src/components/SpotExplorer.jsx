import { useCallback, useEffect, useMemo } from "react";
import FramePlayer from "./FramePlayer.jsx";
import SearchBar from "./SearchBar.jsx";
import CosmicRayHint from "./CosmicRayHint.jsx";
import SearchProgress from "./SearchProgress.jsx";
import useFrames from "../hooks/useFrames.js";
import { formatRaDec } from "../lib/coords.js";
import { rendererFor } from "../lib/renderers.js";
import featuredSpots from "../data/featuredSpots.js";

// "Spot on the sky" mode: every SPHEREx image of one fixed position, in time order.
//
// target: { ra, dec, label, featuredId? }. A featured spot (data/featuredSpots.js) also picks the
// band, the starting view, whether the brightness chart opens, and markers for the sky map.
export default function SpotExplorer({ target, onTarget, aladin, band, setBand, group, size, onFootprints, onMarkers }) {
  const { frames, totalFrames, loading, error } = useFrames(target, band, group);
  const centerFor = useCallback(() => ({ ra: target.ra, dec: target.dec, size }), [target, size]);
  const renderer = useMemo(() => rendererFor(band), [band]);
  const preset = featuredSpots.find((f) => f.id === target?.featuredId) ?? null;
  const flagContext = useMemo(() => ({ mode: "spot", targetLabel: target?.label ?? null }), [target]);

  function pick(f) {
    setBand?.(f.band);
    onTarget({ ...f.target, featuredId: f.id });
  }

  useEffect(() => {
    onMarkers?.(preset?.markers ?? target?.markers ?? []);
  }, [preset, target, onMarkers]);

  // Outline every image on the sky map, the way IRSA's viewer shows its coverage.
  useEffect(() => {
    onFootprints?.(frames.map((f) => f.footprint).filter(Boolean));
  }, [frames, onFootprints]);

  return (
    <div className="explorer spot-explorer">
      <SearchBar aladin={aladin} onTarget={onTarget} />

      <div className="featured" role="group" aria-label="Featured stars">
        <p className="field-label">Featured stars</p>
        <ul>
          {featuredSpots.map((f, i) => (
            <li key={f.id} className="reveal" style={{ "--delay": `${200 + i * 60}ms` }}>
              <button
                type="button"
                className="feature-chip"
                aria-pressed={preset?.id === f.id}
                onClick={() => pick(f)}
                title={f.blurb}
              >
                <span className="feature-name">{f.label}</span>
                <span className="feature-kind">{f.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {!target && (
        <div className="empty-state">
          <h2>Pick a spot on the sky</h2>
          <p>
            Search for a star, galaxy or nebula (try <em>M42</em>, the Orion Nebula), type coordinates, or click
            the sky map. We'll find every SPHEREx image of that spot and play them in order.
          </p>
        </div>
      )}

      {target && (
        <div className="result-heading" key={`${target.ra},${target.dec}`}>
          <h2>{target.label || "Selected spot"}</h2>
          {preset && <p className="blurb">{preset.blurb}</p>}
          <p className="muted">
            {formatRaDec(target)}
            {!loading && !error && frames.length > 0 && ` · showing ${frames.length} of ${totalFrames} images`}
          </p>
        </div>
      )}

      {loading && (
        <SearchProgress
          label="Searching SPHEREx images…"
          expectedSeconds={3}
          typical="usually 1–5 s"
          slowNote="IRSA's image search is slower than usual right now. Still working…"
          verySlowNote="IRSA seems busy. It usually recovers within a minute or two; the search will finish on its own."
        />
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {target && !loading && !error && frames.length === 0 && (
        <p className="muted">SPHEREx hasn't released any images of this spot in this band yet.</p>
      )}
      {target && frames.length > 0 && (
        <FramePlayer
          key={`${size}-${target.featuredId ?? ""}`}
          frames={frames}
          centerFor={centerFor}
          renderer={renderer}
          initialView={preset?.view ?? "picture"}
          lightCurveOpen={Boolean(preset?.lightCurve)}
          flagContext={flagContext}
          subject="the centre of the picture"
        />
      )}
      {target && frames.length > 0 && band === "color" && <ColorHint />}
      {target && frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

// Short on screen, with the full explanation one click away. Shared with ObjectExplorer.
export function ColorHint() {
  return (
    <div className="muted small hint color-hint">
      <p>
        <strong>False colour:</strong> band 5 (3.83–4.41 µm) as red, band 3 (1.63–2.41 µm) as green, band 1
        (0.75–1.09 µm) as blue. Red things are brighter at longer infrared wavelengths (warm dust, stars behind
        dust, hydrogen gas, brown dwarfs); blue-white things are brighter at shorter ones (most unobscured stars).
        Colours compare bands, not temperatures. The bands were taken hours to days apart, so moving objects show in
        one colour only.
      </p>
      <details className="learn-more">
        <summary>Learn more</summary>
        <p>
          Colour here is a translation, not what your eyes would see. SPHEREx sees infrared light that human eyes
          can't, so we assign three of its bands to colours: band 5 (3.83–4.41 µm) as red, band 3 (1.63–2.41 µm)
          as green and band 1 (0.75–1.09 µm) as blue. Each band is balanced separately, so a colour shows how an
          object's brightness compares between bands, not its true temperature. Red means brighter at longer
          wavelengths: dust warmed by nearby stars, stars seen through dust clouds (dust dims shorter wavelengths
          more), glowing hydrogen in nebulae, and cool objects such as brown dwarfs. Blue or white means brighter at
          shorter wavelengths, like most stars with little dust in the way. The three bands are separate exposures
          taken hours to days apart, so anything that moved in between shows up in just one colour.
        </p>
      </details>
    </div>
  );
}

import { useCallback } from "react";
import FramePlayer from "./FramePlayer.jsx";
import SearchBar from "./SearchBar.jsx";
import CosmicRayHint from "./CosmicRayHint.jsx";
import useFrames from "../hooks/useFrames.js";
import { formatRaDec } from "../lib/coords.js";

// "Spot on the sky" mode: every SPHEREx image of one fixed position, in time order.
export default function SpotExplorer({ target, onTarget, aladin, band, group }) {
  const { frames, totalFrames, loading, error } = useFrames(target, band, group);
  const centerFor = useCallback(() => ({ ra: target.ra, dec: target.dec }), [target]);

  return (
    <div className="explorer spot-explorer">
      <SearchBar aladin={aladin} onTarget={onTarget} />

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
          <p className="muted">
            {formatRaDec(target)}
            {!loading && !error && frames.length > 0 && ` · showing ${frames.length} of ${totalFrames} images`}
          </p>
        </div>
      )}

      {loading && <p className="loading-line" aria-live="polite">Searching SPHEREx images…</p>}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {target && !loading && !error && frames.length === 0 && (
        <p className="muted">SPHEREx hasn't released any images of this spot in this band yet.</p>
      )}
      {target && frames.length > 0 && <FramePlayer frames={frames} centerFor={centerFor} />}
      {target && frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

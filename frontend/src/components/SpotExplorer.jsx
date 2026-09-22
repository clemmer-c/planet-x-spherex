import { useCallback } from "react";
import FramePlayer from "./FramePlayer.jsx";
import useFrames from "../hooks/useFrames.js";
import CosmicRayHint from "./CosmicRayHint.jsx";

// "Spot on the sky" mode: every SPHEREx image of one fixed position, in time order.
export default function SpotExplorer({ target, band, group }) {
  const { frames, totalFrames, loading, error } = useFrames(target, band, group);
  const centerFor = useCallback(() => ({ ra: target.ra, dec: target.dec }), [target]);

  if (!target) return <p>Search for an object or click the sky map to pick a spot.</p>;
  return (
    <div className="spot-explorer">
      {loading && <p aria-live="polite">Searching SPHEREx images…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && frames.length === 0 && (
        <p>SPHEREx hasn't released any images of this spot in this band yet.</p>
      )}
      {!loading && !error && frames.length > 0 && (
        <p>
          Showing {frames.length} of {totalFrames} images of this spot.
        </p>
      )}
      {frames.length > 0 && <FramePlayer frames={frames} centerFor={centerFor} />}
      {frames.length > 0 && <CosmicRayHint />}
    </div>
  );
}

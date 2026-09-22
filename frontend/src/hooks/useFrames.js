import { useEffect, useState } from "react";
import { fetchFrames } from "../api/client.js";
import { apiBand } from "../lib/renderers.js";

const EMPTY = { frames: [], totalFrames: 0, loading: false, error: null };

// Loads the list of SPHEREx frames for a target, band and grouping. Cancels the old request
// when any of them change, so a slow answer for an old search can't overwrite a newer one.
export default function useFrames(target, band, group) {
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    if (!target) return undefined;
    const controller = new AbortController();
    setState({ ...EMPTY, loading: true });
    fetchFrames({ ra: target.ra, dec: target.dec, band: apiBand(band), group }, { signal: controller.signal })
      .then((data) =>
        setState({ frames: data.frames, totalFrames: data.total_frames, loading: false, error: null }),
      )
      .catch((err) => {
        if (err.name !== "AbortError") setState({ ...EMPTY, error: err.message });
      });
    return () => controller.abort();
  }, [target, band, group]);

  return state;
}

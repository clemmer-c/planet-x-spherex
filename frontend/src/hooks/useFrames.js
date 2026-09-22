import { useEffect, useState } from "react";
import { fetchFrames } from "../api/client.js";

// Loads the list of SPHEREx frames for a target and band. Cancels the old request when the
// target changes, so a slow answer for an old search can't overwrite a newer one.
export default function useFrames(target, band) {
  const [state, setState] = useState({ frames: [], loading: false, error: null });

  useEffect(() => {
    if (!target) return undefined;
    const controller = new AbortController();
    setState({ frames: [], loading: true, error: null });
    fetchFrames({ ra: target.ra, dec: target.dec, band }, { signal: controller.signal })
      .then((data) => setState({ frames: data.frames, loading: false, error: null }))
      .catch((err) => {
        if (err.name !== "AbortError") setState({ frames: [], loading: false, error: err.message });
      });
    return () => controller.abort();
  }, [target, band]);

  return state;
}

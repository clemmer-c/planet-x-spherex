import { useEffect, useState } from "react";
import { fetchObjectTrack } from "../api/client.js";
import { apiBand } from "../lib/renderers.js";

const EMPTY = { object: null, frames: [], totalFrames: 0, loading: false, error: null, matches: null, key: null };

// Identifies one request. Results carry it, so callers can tell whether what they hold belongs to
// the search on screen (right after a new search, React still hands out the previous results for
// one render).
export function trackKey(query, band, group) {
  return query ? JSON.stringify([query, band ?? null, group]) : null;
}

// Loads SPHEREx frames of a moving object. query = { name } or { naif_id }, or null to do nothing.
// The first search for an object can take up to a minute (IRSA works out its orbit and checks
// every exposure); after that the backend answers from its cache.
export default function useObjectTrack(query, band, group) {
  const [state, setState] = useState(EMPTY);
  const key = trackKey(query, band, group);

  useEffect(() => {
    if (!key) {
      setState(EMPTY);
      return undefined;
    }
    const controller = new AbortController();
    setState({ ...EMPTY, loading: true, key });
    const [q, b, g] = JSON.parse(key);
    fetchObjectTrack(q, { band: apiBand(b), group: g }, { signal: controller.signal })
      .then((data) =>
        setState({ ...EMPTY, object: data.object, frames: data.frames, totalFrames: data.total_frames, key }),
      )
      .catch((err) => {
        if (err.name !== "AbortError") setState({ ...EMPTY, error: err.message, matches: err.matches, key });
      });
    return () => controller.abort();
  }, [key]);

  // Until the effect above has run for a new key, report "loading" rather than stale results.
  return state.key === key ? state : { ...EMPTY, loading: Boolean(key), key };
}

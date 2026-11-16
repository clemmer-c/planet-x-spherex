import { useEffect, useState } from "react";
import { fetchObjectTrack } from "../api/client.js";
import { apiBand } from "../lib/renderers.js";
import { channelInfo, pickByWavelength } from "../lib/channels.js";

const EMPTY = { object: null, frames: [], totalFrames: 0, loading: false, error: null, matches: null, key: null };

// Identifies one request. Results carry it, so callers can tell whether what they hold belongs to
// the search on screen (right after a new search, React still hands out the previous results for
// one render).
export function trackKey(query, band, group, channel = null) {
  return query ? JSON.stringify([query, band ?? null, group, band === "wl" ? channel ?? null : null]) : null;
}

const objectAt = (f) => (f.object_ra != null ? { ra: f.object_ra, dec: f.object_dec } : null);

// Loads SPHEREx frames of a moving object. query = { name } or { naif_id }, or null to do nothing.
// The first search for an object can take up to a minute (IRSA works out its orbit and checks
// every exposure); after that the backend answers from its cache.
//
// band "wl" with a channel: per visit, the image whose filter saw the object closest to that
// channel's wavelength (lib/channels.js), like useFrames.
export default function useObjectTrack(query, band, group, channel = null) {
  const [state, setState] = useState(EMPTY);
  const key = trackKey(query, band, group, channel);

  useEffect(() => {
    if (!key) {
      setState(EMPTY);
      return undefined;
    }
    const controller = new AbortController();
    setState({ ...EMPTY, loading: true, key });
    const [q, b, g, ch] = JSON.parse(key);
    fetchObjectTrack(q, { band: apiBand(b, ch), group: ch ? "all" : g }, { signal: controller.signal })
      .then((data) => {
        const frames = ch ? pickByWavelength(data.frames, objectAt, channelInfo(ch).um, g) : data.frames;
        setState({ ...EMPTY, object: data.object, frames, totalFrames: data.total_frames, key });
      })
      .catch((err) => {
        if (err.name !== "AbortError") setState({ ...EMPTY, error: err.message, matches: err.matches, key });
      });
    return () => controller.abort();
  }, [key]);

  // Until the effect above has run for a new key, report "loading" rather than stale results.
  return state.key === key ? state : { ...EMPTY, loading: Boolean(key), key };
}

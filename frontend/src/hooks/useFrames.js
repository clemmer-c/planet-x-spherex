import { useEffect, useState } from "react";
import { fetchFrames } from "../api/client.js";
import { apiBand } from "../lib/renderers.js";
import { channelInfo, pickByWavelength } from "../lib/channels.js";

const EMPTY = { frames: [], totalFrames: 0, loading: false, error: null };

// Loads the list of SPHEREx frames for a target, band and grouping. Cancels the old request
// when any of them change, so a slow answer for an old search can't overwrite a newer one.
//
// band "wl" with a channel (1-102): every image of the band holding that channel, then for each
// visit (grouping) the one whose filter saw the target closest to the channel's wavelength
// (lib/channels.js). Each frame then carries est_um and gap_pct.
export default function useFrames(target, band, group, channel = null) {
  const [state, setState] = useState(EMPTY);
  const wl = band === "wl" && channel ? channel : null;

  useEffect(() => {
    if (!target) return undefined;
    const controller = new AbortController();
    setState({ ...EMPTY, loading: true });
    fetchFrames(
      { ra: target.ra, dec: target.dec, band: apiBand(band, wl), group: wl ? "all" : group },
      { signal: controller.signal },
    )
      .then((data) => {
        const frames = wl
          ? pickByWavelength(data.frames, () => target, channelInfo(wl).um, group)
          : data.frames;
        setState({ frames, totalFrames: data.total_frames, loading: false, error: null });
      })
      .catch((err) => {
        if (err.name !== "AbortError") setState({ ...EMPTY, error: err.message });
      });
    return () => controller.abort();
  }, [target, band, group, wl]);

  return state;
}

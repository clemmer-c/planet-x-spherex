// Marking something across frames for "Flag something that moved" (components/FlagPanel.jsx).
// The server does the real judging (backend services/flags.py); these helpers only build the
// submission and give instant feedback while marking.

export const FRAMES_NEEDED = 3;

export function frameKey(frame) {
  return frame.obs_id || frame.access_url;
}

// One mark: where the visitor clicked in one frame.
export function makeMark(frame, point) {
  return {
    key: frameKey(frame),
    access_url: frame.access_url,
    obs_id: frame.obs_id ?? null,
    time: frame.time_start,
    mjd: frame.mjd_start,
    ra: point.ra,
    dec: point.dec,
  };
}

// Marks in time order, one per frame (a newer mark on the same frame replaces the older one).
export function addMark(marks, mark) {
  const rest = marks.filter((m) => m.key !== mark.key);
  return [...rest, mark].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

export function removeMark(marks, key) {
  return marks.filter((m) => m.key !== key);
}

export function toSubmission(marks, context, { name, note, website } = {}) {
  return {
    mode: context.mode,
    band: context.band ?? null,
    target_label: context.targetLabel ?? null,
    center_ra: context.centerRa,
    center_dec: context.centerDec,
    detections: marks.map(({ access_url, obs_id, time, mjd, ra, dec }) => ({ access_url, obs_id, time, mjd, ra, dec })),
    name: name?.trim() || null,
    note: note?.trim() || null,
    website: website || "",
  };
}

export const STATUS_LABELS = {
  "needs-more-frames": "Needs more frames",
  inconsistent: "Positions don't line up",
  stationary: "Didn't move",
  known: "Known object",
  candidate: "Candidate",
  confirmed: "Confirmed",
  rejected: "Rejected",
};

// The site's verdict on a flag, in the page's language. The server sends the same text in English
// (backend services/flags.py assess); it's rebuilt here from the flag's fields so it can be translated.
export function statusDetail(t, flag) {
  const n = flag.n_frames ?? 0;
  switch (flag.status) {
    case "known":
      return t("flagStatus.detail.known", { name: flag.known_name ?? "" });
    case "needs-more-frames":
      return t("flagStatus.detail.needs", { n, more: Math.max(1, FRAMES_NEEDED - n) });
    case "stationary":
      return t("flagStatus.detail.stationary");
    case "inconsistent":
      return t("flagStatus.detail.inconsistent");
    case "candidate":
      return t("flagStatus.detail.candidate", { n });
    case "confirmed":
      return t("flagStatus.detail.confirmed");
    case "rejected":
      return t("flagStatus.detail.rejected");
    default:
      return flag.status_detail ?? "";
  }
}

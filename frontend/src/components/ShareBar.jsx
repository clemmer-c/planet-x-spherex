import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18n.jsx";
import {
  MAX_EXPORT_FRAMES,
  downloadBlob,
  exportIndices,
  fileStem,
  makeGif,
  makeVideo,
  videoMimeType,
} from "../lib/animation.js";
import { scaleBar } from "../lib/scalebar.js";

// Under the player: "Copy link" (the address bar always holds the current view, see
// lib/urlState.js) and "Download animation" as a GIF or a video.
//
// exportFrames() -> [{ url, date, marker?, marks? }] for the frames in the current view
// title: caption for the animation, e.g. "3I/ATLAS · SPHEREx band 3"
export default function ShareBar({ exportFrames, title, label, band, sizeDeg, delayMs, smooth, disabled }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(null); // null | "ok" | "manual"
  const [menu, setMenu] = useState(false);
  const [job, setJob] = useState(null); // { kind, phase, done, total } | { error }
  const controllerRef = useRef(null);
  const linkRef = useRef(null);
  const videoType = videoMimeType();

  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(() => {
    if (copied !== "ok") return undefined;
    const id = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(id);
  }, [copied]);

  async function copyLink() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
    } catch {
      setCopied("manual"); // no clipboard access (e.g. not https): show the link to copy by hand
      requestAnimationFrame(() => linkRef.current?.select());
    }
  }

  async function make(kind) {
    setMenu(false);
    const controller = new AbortController();
    controllerRef.current = controller;
    const all = exportFrames();
    const frames = exportIndices(all.length).map((i) => all[i]);
    setJob({ kind, phase: "load", done: 0, total: frames.length });
    const options = {
      delayMs,
      smooth,
      bar: scaleBar(sizeDeg),
      text: {
        title,
        credit: t("share.credit"),
        counter: (i, n) => t("share.counter", { i, n }),
      },
    };
    const onProgress = (p) => setJob((j) => (j && !j.error ? { ...j, ...p } : j));
    try {
      if (kind === "gif") {
        const blob = await makeGif(frames, options, { signal: controller.signal, onProgress });
        downloadBlob(blob, `${fileStem(label, band)}.gif`);
      } else {
        const { blob, extension } = await makeVideo(frames, options, { signal: controller.signal, onProgress });
        downloadBlob(blob, `${fileStem(label, band)}.${extension}`);
      }
      setJob(null);
    } catch (err) {
      if (err.name === "AbortError") setJob(null);
      else setJob({ error: err.message === "none" ? t("share.noFrames") : err.message === "unsupported" ? t("share.noVideo") : err.message });
    }
  }

  const busy = job && !job.error;
  const phaseText =
    busy &&
    (job.phase === "load"
      ? t("share.loading", { done: job.done, total: job.total })
      : job.phase === "record"
        ? t("share.recording", { done: job.done, total: job.total })
        : t("share.encoding", { done: job.done, total: job.total }));

  return (
    <div className="share-bar">
      <div className="button-row">
        <button type="button" className="btn btn-ghost btn-small" onClick={copyLink}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          </svg>
          {copied === "ok" ? t("share.copied") : t("share.copyLink")}
        </button>
        <div className="menu-wrap">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            aria-expanded={menu}
            aria-haspopup="true"
            disabled={disabled || busy}
            onClick={() => setMenu((m) => !m)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
            {t("share.download")}
          </button>
          {menu && (
            <div className="menu" role="group" aria-label={t("share.download")}>
              <button type="button" className="menu-item" onClick={() => make("gif")}>
                <strong>{t("share.gif")}</strong>
                <span className="muted small">{t("share.gifNote")}</span>
              </button>
              <button type="button" className="menu-item" onClick={() => make("video")} disabled={!videoType}>
                <strong>{videoType?.startsWith("video/mp4") ? t("share.mp4") : t("share.webm")}</strong>
                <span className="muted small">{videoType ? t("share.videoNote") : t("share.noVideo")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      {copied === "manual" && (
        <label className="field share-manual">
          <span className="field-label">{t("share.copyManually")}</span>
          <input ref={linkRef} readOnly value={window.location.href} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <p className="visually-hidden" aria-live="polite">
        {copied === "ok" ? t("share.copiedLong") : ""}
      </p>
      {busy && (
        <div className="spectrum-progress" aria-live="polite">
          <span className="muted small">{phaseText}</span>
          <span className="progress-bar" aria-hidden="true">
            <span style={{ width: `${job.total ? (100 * job.done) / job.total : 0}%` }} />
          </span>
          <button type="button" className="link-button small" onClick={() => controllerRef.current?.abort()}>
            {t("common.cancel")}
          </button>
        </div>
      )}
      {job?.error && (
        <p className="alert small" role="alert">
          {t("share.failed", { error: job.error })}
        </p>
      )}
      {!busy && <p className="muted small share-note">{t("share.note", { max: MAX_EXPORT_FRAMES })}</p>}
    </div>
  );
}

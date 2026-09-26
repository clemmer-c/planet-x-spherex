import { useState } from "react";
import { submitFlag } from "../api/client.js";
import { FRAMES_NEEDED, frameKey, removeMark, statusDetail, toSubmission } from "../lib/flags.js";
import { useI18n } from "../i18n/I18n.jsx";

const DATE_OPTIONS = { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" };

// "Flag something that moved": mark one thing in several frames and send it to the Discovery log.
// The server checks the marks (enough frames? a steady straight path? a known object?) and says
// what it thinks; see backend services/flags.py.
export function openDiscoveryLog(id) {
  window.dispatchEvent(new CustomEvent("spherex:open-log", { detail: { id } }));
}

export default function FlagPanel({
  flagging,
  onFlagging,
  marks,
  onMarks,
  frames,
  currentKey,
  onGoTo,
  onNext,
  onMarkTarget,
  context,
}) {
  const { t, dateFmt } = useI18n();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState(""); // a trap for spam bots; people never see it
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const indexOf = (key) => frames.findIndex((f) => frameKey(f) === key);
  const markedHere = marks.some((m) => m.key === currentKey);
  const left = Math.max(0, FRAMES_NEEDED - marks.length);

  async function send(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const flag = await submitFlag(toSubmission(marks, context, { name, note, website }));
      setResult(flag);
      onMarks([]);
      onFlagging(false);
      setNote("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  if (!flagging) {
    return (
      <div className="flag-panel">
        {result && <FlagResult flag={result} onClose={() => setResult(null)} />}
        <div className="flag-intro">
          <button type="button" className="btn btn-ghost" onClick={() => onFlagging(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
            </svg>
            {t("flag.button")}
          </button>
          <span className="muted small">{t("flag.intro", { n: FRAMES_NEEDED })}</span>
        </div>
      </div>
    );
  }

  return (
    <form className="flag-panel is-open" onSubmit={send}>
      <p className="field-label">{t("flag.button")}</p>
      <ol className="flag-steps small">
        <li>{t("flag.step1")}</li>
        <li>{t("flag.step2")}</li>
        <li>{t("flag.step3", { n: FRAMES_NEEDED })}</li>
      </ol>
      <p className="flag-progress" aria-live="polite">
        <strong>{t("flag.progress", { n: marks.length, of: FRAMES_NEEDED })}</strong>
        {left > 0 ? <span className="muted"> · {t("flag.toGo", { n: left })}</span> : <span className="muted"> · {t("flag.ready")}</span>}
        {!markedHere && <span className="muted"> · {t("flag.notHere")}</span>}
      </p>
      {marks.length > 0 && (
        <ul className="mark-list small">
          {marks.map((m) => {
            const i = indexOf(m.key);
            return (
              <li key={m.key} className={m.key === currentKey ? "is-current" : undefined}>
                <button type="button" className="link-button" onClick={() => i >= 0 && onGoTo(i)}>
                  {t("slider.count", { i: i + 1 })}
                </button>
                <span className="muted">{dateFmt(DATE_OPTIONS).format(new Date(m.time))} UTC</span>
                <button
                  type="button"
                  className="link-button"
                  aria-label={t("flag.removeAria", { i: i + 1 })}
                  onClick={() => onMarks(removeMark(marks, m.key))}
                >
                  {t("flag.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="button-row">
        {onMarkTarget && (
          <button type="button" className="btn btn-ghost btn-small" onClick={onMarkTarget}>
            {t("flag.markRing")}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small" onClick={onNext}>
          {t("flag.next")}
        </button>
        {marks.length > 0 && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => onMarks([])}>
            {t("flag.clear")}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small" onClick={() => onFlagging(false)}>
          {t("common.cancel")}
        </button>
      </div>
      <div className="flag-fields">
        <label className="field">
          <span className="field-label">{t("flag.name")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" />
        </label>
        <label className="field">
          <span className="field-label">{t("flag.note")}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
        </label>
        <label className="trap" aria-hidden="true">
          Website
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
      </div>
      <p className="muted small">{t("flag.privacy")}</p>
      {error && (
        <p className="alert small" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={!marks.length || sending}>
        {sending ? t("flag.checking") : marks.length < FRAMES_NEEDED ? t("flag.sendAnyway", { n: marks.length }) : t("flag.send")}
      </button>
    </form>
  );
}

function FlagResult({ flag, onClose }) {
  const { t } = useI18n();
  return (
    <div className={`flag-result status-${flag.status}`} role="status">
      <p>
        <span className={`status-chip status-${flag.status}`}>{t(`flagStatus.${flag.status}`)}</span>{" "}
        {statusDetail(t, flag)}
      </p>
      <div className="button-row">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => openDiscoveryLog(flag.id)}>
          {t("flag.seeInLog")}
        </button>
        <button type="button" className="link-button small" onClick={onClose}>
          {t("flag.dismiss")}
        </button>
      </div>
    </div>
  );
}

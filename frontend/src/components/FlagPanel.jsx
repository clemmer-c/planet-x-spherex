import { useState } from "react";
import { submitFlag } from "../api/client.js";
import { FRAMES_NEEDED, STATUS_LABELS, frameKey, removeMark, toSubmission } from "../lib/flags.js";

const DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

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
            Flag something that moved
          </button>
          <span className="muted small">
            Spotted a dot moving across the stars? Mark it in {FRAMES_NEEDED} frames and add it to the public Discovery log.
          </span>
        </div>
      </div>
    );
  }

  return (
    <form className="flag-panel is-open" onSubmit={send}>
      <p className="field-label">Flag something that moved</p>
      <ol className="flag-steps small">
        <li>
          Click the moving thing in the picture{" "}
          <span className="muted">(or a dashed yellow square in "What changed")</span>.
        </li>
        <li>Go to the next frame and click it again where it is now. Repeat.</li>
        <li>
          Send it once it's marked in at least {FRAMES_NEEDED} frames. The site checks it moves in a steady straight line and
          isn't a known asteroid.
        </li>
      </ol>
      <p className="flag-progress" aria-live="polite">
        <strong>
          {marks.length} of {FRAMES_NEEDED} frames marked
        </strong>
        {left > 0 ? <span className="muted"> · {left} to go</span> : <span className="muted"> · ready to send</span>}
        {!markedHere && <span className="muted"> · this frame isn't marked yet</span>}
      </p>
      {marks.length > 0 && (
        <ul className="mark-list small">
          {marks.map((m) => {
            const i = indexOf(m.key);
            return (
              <li key={m.key} className={m.key === currentKey ? "is-current" : undefined}>
                <button type="button" className="link-button" onClick={() => i >= 0 && onGoTo(i)}>
                  Frame {i + 1}
                </button>
                <span className="muted">{DATE_FMT.format(new Date(m.time))} UTC</span>
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Remove the mark in frame ${i + 1}`}
                  onClick={() => onMarks(removeMark(marks, m.key))}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="button-row">
        {onMarkTarget && (
          <button type="button" className="btn btn-ghost btn-small" onClick={onMarkTarget}>
            Mark the ring's position
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small" onClick={onNext}>
          Next frame →
        </button>
        {marks.length > 0 && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => onMarks([])}>
            Clear marks
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small" onClick={() => onFlagging(false)}>
          Cancel
        </button>
      </div>
      <div className="flag-fields">
        <label className="field">
          <span className="field-label">Your name or nickname (optional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" />
        </label>
        <label className="field">
          <span className="field-label">What did you see? (optional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
        </label>
        <label className="trap" aria-hidden="true">
          Website
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
      </div>
      <p className="muted small">
        Positions and dates appear on the Discovery log straight away; names and notes after a quick check by the team.
      </p>
      {error && (
        <p className="alert small" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={!marks.length || sending}>
        {sending ? "Checking…" : marks.length < FRAMES_NEEDED ? `Send anyway (${marks.length} frame${marks.length === 1 ? "" : "s"})` : "Send flag"}
      </button>
    </form>
  );
}

function FlagResult({ flag, onClose }) {
  return (
    <div className={`flag-result status-${flag.status}`} role="status">
      <p>
        <span className={`status-chip status-${flag.status}`}>{STATUS_LABELS[flag.status] ?? flag.status}</span>{" "}
        {flag.status_detail}
      </p>
      <div className="button-row">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => openDiscoveryLog(flag.id)}>
          See it in the Discovery log
        </button>
        <button type="button" className="link-button small" onClick={onClose}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

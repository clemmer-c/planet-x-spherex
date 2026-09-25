import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchAdminFlags, fetchDiscoveryLog, moderateFlag } from "../api/client.js";
import { FRAMES_NEEDED, STATUS_LABELS } from "../lib/flags.js";
import { formatRaDec } from "../lib/coords.js";

// The public Discovery log: everything visitors have flagged, newest first, with the site's verdict.
// Positions, dates and verdicts are public at once; names and notes after the team approves them.
// Open the page with #admin at the end of the address to moderate (needs the ADMIN_TOKEN).
const DATE_FMT = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const FILTERS = [
  { value: "all", label: "All" },
  { value: "candidate", label: "Candidates" },
  { value: "confirmed", label: "Confirmed" },
  { value: "known", label: "Known objects" },
  { value: "other", label: "Other" },
];
const ORDER = ["confirmed", "candidate", "known", "needs-more-frames", "stationary", "inconsistent", "rejected"];

function dateRange(a, b) {
  if (!a) return "";
  const da = DATE_FMT.format(new Date(a));
  const db = b ? DATE_FMT.format(new Date(b)) : da;
  return da === db ? da : `${da} – ${db}`;
}

function describeMotion(f) {
  if (f.rate_arcsec_per_hour == null || f.n_frames < 2) return null;
  const px = f.rate_arcsec_per_hour / 6.15;
  return `moving ${f.rate_arcsec_per_hour.toFixed(f.rate_arcsec_per_hour < 10 ? 1 : 0)}″ per hour (${px.toFixed(px < 1 ? 2 : 1)} SPHEREx pixels per hour)`;
}

export default function DiscoveryLog({ highlightId, onOpen }) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [filter, setFilter] = useState("all");
  const admin = typeof window !== "undefined" && window.location.hash === "#admin";

  const load = useCallback(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading" }));
    fetchDiscoveryLog({ limit: 100 }, { signal: controller.signal })
      .then((data) => setState({ status: "ready", data, error: null }))
      .catch((err) => err.name !== "AbortError" && setState({ status: "error", data: null, error: err.message }));
    return () => controller.abort();
  }, []);

  useEffect(() => load(), [load, highlightId]);

  useEffect(() => {
    if (!highlightId || state.status !== "ready") return;
    document.getElementById(`flag-${highlightId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightId, state.status]);

  const flags = state.data?.flags ?? [];
  const shown = useMemo(
    () =>
      flags.filter((f) =>
        filter === "all"
          ? true
          : filter === "other"
            ? !["candidate", "confirmed", "known"].includes(f.status)
            : f.status === filter,
      ),
    [flags, filter],
  );
  const counts = state.data?.counts ?? {};

  return (
    <div className="discovery-log">
      <div className="result-heading">
        <h2>Discovery log</h2>
        <p className="blurb">
          Everything visitors have flagged as moving, newest first. Clyde Tombaugh found Pluto in 1930 by blinking between
          photographs of the same stars; here anyone can do the same with SPHEREx.
        </p>
        <p className="muted small">
          Each flag is checked automatically: it must be marked in at least {FRAMES_NEEDED} frames, move along one steady
          straight path, and not be a known asteroid or comet (checked with SkyBoT). What passes is a <em>candidate</em>;
          the team then reviews candidates and marks them confirmed or rejected.
        </p>
      </div>

      <div className="log-counts" aria-label="Flags by status">
        {ORDER.filter((s) => counts[s]).map((s) => (
          <span key={s} className={`status-chip status-${s}`}>
            {STATUS_LABELS[s]} · {counts[s]}
          </span>
        ))}
        {state.status === "ready" && !flags.length && <span className="muted small">No flags yet. Be the first!</span>}
      </div>

      <div className="log-toolbar">
        <div className="speed" role="radiogroup" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" role="radio" aria-checked={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={load} disabled={state.status === "loading"}>
          Refresh
        </button>
      </div>

      {state.status === "loading" && !state.data && <p className="muted">Loading the log…</p>}
      {state.status === "error" && (
        <p className="alert" role="alert">
          Couldn't load the log: {state.error}
        </p>
      )}
      {state.data && !state.data.permanent && (
        <p className="muted small">
          Note: this server is storing flags in a temporary file, so they are cleared when it restarts.
        </p>
      )}

      <ol className="log-list">
        {shown.map((f) => (
          <li key={f.id} id={`flag-${f.id}`} className={`log-entry${f.id === highlightId ? " is-highlight" : ""}`}>
            <div className="log-entry-top">
              <span className={`status-chip status-${f.status}`}>
                {STATUS_LABELS[f.status] ?? f.status}
                {f.reviewed && " ✓"}
              </span>
              <span className="muted small">Flagged {DATE_FMT.format(new Date(f.created_at))}</span>
            </div>
            <p className="log-title">
              {f.known_name ? f.known_name : f.target_label || "Unnamed spot"}
              <span className="muted small"> · {formatRaDec({ ra: f.center_ra, dec: f.center_dec }, 3)}</span>
            </p>
            <p className="small">
              {f.n_frames} frame{f.n_frames === 1 ? "" : "s"} · {dateRange(f.first_time, f.last_time)}
              {describeMotion(f) && ` · ${describeMotion(f)}`}
              {f.band && ` · band ${f.band}`}
            </p>
            {f.status_detail && <p className="muted small">{f.status_detail}</p>}
            {(f.name || f.note) && (
              <p className="log-note small">
                {f.note && <>“{f.note}”</>}
                {f.name && <span className="muted"> — {f.name}</span>}
              </p>
            )}
            {f.note_pending && <p className="muted small">Name/note waiting for a quick check.</p>}
            <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpen(f)}>
              Look at it
            </button>
          </li>
        ))}
      </ol>

      {admin && <AdminPanel onChanged={load} />}
    </div>
  );
}

function AdminPanel({ onChanged }) {
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem("spherex-admin-token") || "";
    } catch {
      return "";
    }
  });
  const [flags, setFlags] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    if (!token) return;
    setError(null);
    fetchAdminFlags(token)
      .then((d) => setFlags(d.flags))
      .catch((e) => setError(e.message));
  }, [token]);

  async function act(id, change) {
    try {
      await moderateFlag(id, change, token);
      load();
      onChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <section className="admin-panel">
      <h3>Moderation</h3>
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            sessionStorage.setItem("spherex-admin-token", token);
          } catch {
            /* private window: fine, just not remembered */
          }
          load();
        }}
      >
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Admin token" autoComplete="off" />
        <button type="submit" className="btn btn-primary">
          Load
        </button>
      </form>
      {error && <p className="alert small">{error}</p>}
      {flags && (
        <ul className="admin-list">
          {flags.map((f) => (
            <li key={f.id}>
              <p className="small">
                <strong>{f.id}</strong> · {STATUS_LABELS[f.status] ?? f.status} (automatic: {STATUS_LABELS[f.automatic_status]})
                {f.hidden && " · hidden"}
              </p>
              {(f.name || f.note) && (
                <p className="small">
                  {f.name && <strong>{f.name}: </strong>}
                  {f.note}
                  {!f.notes_approved && <span className="muted"> (not approved)</span>}
                </p>
              )}
              <div className="button-row">
                {(f.name || f.note) && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => act(f.id, { approve_notes: !f.notes_approved })}>
                    {f.notes_approved ? "Unapprove note" : "Approve note"}
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => act(f.id, { status: "confirmed" })}>
                  Confirm
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => act(f.id, { status: "rejected" })}>
                  Reject
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => act(f.id, { status: "clear" })}>
                  Clear review
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => act(f.id, { hidden: !f.hidden })}>
                  {f.hidden ? "Unhide" : "Hide"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

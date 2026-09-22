import { useState } from "react";
import featured from "../data/featured.js";

// Search box for comets, asteroids and planets, plus the featured list and, when a name is
// ambiguous, a list of matches to pick from.
//
// onSearch(query, preset?)  query = { name } or { naif_id }; preset = a featured entry
export default function ObjectSearch({ onSearch, matches, activeId }) {
  const [text, setText] = useState("");

  function submit(event) {
    event.preventDefault();
    const name = text.trim();
    if (name) onSearch({ name });
  }

  return (
    <div className="object-search">
      <form onSubmit={submit} className="search">
        <label htmlFor="object-search" className="field-label">
          Comet, asteroid or planet
        </label>
        <div className="search-row">
          <input
            id="object-search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Vesta, 3I, C/2025 N1, Neptune…"
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary">
            Find
          </button>
        </div>
      </form>

      {matches && matches.length > 0 && (
        <div className="object-matches reveal" role="group" aria-label="Matching objects">
          <p>That name matches more than one object. Which did you mean?</p>
          <ul>
            {matches.map((m) => (
              <li key={m.naif_id}>
                <button type="button" className="match" onClick={() => onSearch({ naif_id: m.naif_id })}>
                  <span className="match-name">{m.name}</span>
                  <span className="match-meta">
                    {m.type}
                    {m.designation ? ` · ${m.designation}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="featured" role="group" aria-label="Featured objects">
        <p className="field-label">Featured</p>
        <ul>
          {featured.map((f, i) => (
            <li key={f.id} className="reveal" style={{ "--delay": `${200 + i * 60}ms` }}>
              <button
                type="button"
                className="feature-chip"
                aria-pressed={activeId === f.id}
                onClick={() => onSearch(f.query, f)}
                title={f.blurb}
              >
                <span className="feature-name">{f.label}</span>
                <span className="feature-kind">{f.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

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
      <form onSubmit={submit}>
        <label htmlFor="object-search">Comet, asteroid or planet</label>
        <input
          id="object-search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Vesta, 3I, C/2025 N1, Neptune…"
        />
        <button type="submit">Find</button>
      </form>

      {matches && matches.length > 0 && (
        <div className="object-matches" role="group" aria-label="Matching objects">
          <p>That name matches more than one object. Which did you mean?</p>
          <ul>
            {matches.map((m) => (
              <li key={m.naif_id}>
                <button type="button" onClick={() => onSearch({ naif_id: m.naif_id })}>
                  {m.name}
                </button>{" "}
                <small>
                  {m.type}
                  {m.designation ? ` · ${m.designation}` : ""}
                </small>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="featured" role="group" aria-label="Featured objects">
        <p>Or try one of these:</p>
        <ul>
          {featured.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                aria-pressed={activeId === f.id}
                onClick={() => onSearch(f.query, f)}
                title={f.blurb}
              >
                {f.label}
              </button>{" "}
              <small>{f.kind}</small>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

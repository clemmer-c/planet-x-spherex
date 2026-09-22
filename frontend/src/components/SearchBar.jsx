import { useState } from "react";
import { parseCoordinates } from "../lib/coords.js";

// Accepts coordinates ("127.69 -39.17", "08:30:46.7 -39:10:39") or an object name ("M42").
// Names are resolved through Aladin Lite, which asks the CDS Sesame name resolver.
export default function SearchBar({ aladin, onTarget }) {
  const [text, setText] = useState("");
  const [error, setError] = useState(null);

  function submit(event) {
    event.preventDefault();
    setError(null);
    const coords = parseCoordinates(text);
    if (coords) {
      onTarget({ ...coords, label: text.trim() });
      return;
    }
    if (!aladin) {
      setError("Sky map is still loading. Try again in a moment.");
      return;
    }
    const name = text.trim();
    if (!name) return;
    aladin.gotoObject(name, {
      success: (raDec) => {
        const [ra, dec] = Array.isArray(raDec) ? raDec : aladin.getRaDec();
        onTarget({ ra, dec, label: name });
      },
      error: () => setError(`Couldn't find "${name}".`),
    });
  }

  return (
    <form onSubmit={submit} className="search">
      <label htmlFor="sky-search" className="field-label">
        Star, galaxy or coordinates
      </label>
      <div className="search-row">
        <input
          id="sky-search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="M42, or 127.69 -39.17"
          autoComplete="off"
        />
        <button type="submit" className="btn btn-primary">
          Go
        </button>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

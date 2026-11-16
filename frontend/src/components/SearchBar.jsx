import { useState } from "react";
import { parseCoordinates } from "../lib/coords.js";
import { resolveName } from "../lib/resolveName.js";
import { useI18n } from "../i18n/I18n.jsx";

// Accepts coordinates ("127.69 -39.17", "08:30:46.7 -39:10:39") or an object name ("M42").
// Names are looked up with the Sesame name resolver (lib/resolveName.js), directly rather than
// through the sky map, so searching works even while the map is still loading.
export default function SearchBar({ onTarget }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError(null);
    const coords = parseCoordinates(text);
    if (coords) {
      onTarget({ ...coords, label: text.trim() });
      return;
    }
    const name = text.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const found = await resolveName(name);
      if (found) onTarget({ ...found, label: name });
      else setError(t("search.notFound", { name }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="search">
      <label htmlFor="sky-search" className="field-label">
        {t("search.label")}
      </label>
      <div className="search-row">
        <input
          id="sky-search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("search.placeholder")}
          autoComplete="off"
        />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {t("search.go")}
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

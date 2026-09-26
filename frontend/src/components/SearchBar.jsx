import { useState } from "react";
import { parseCoordinates } from "../lib/coords.js";
import { useI18n } from "../i18n/I18n.jsx";

// Accepts coordinates ("127.69 -39.17", "08:30:46.7 -39:10:39") or an object name ("M42").
// Names are resolved through Aladin Lite, which asks the CDS Sesame name resolver.
export default function SearchBar({ aladin, onTarget }) {
  const { t } = useI18n();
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
      setError(t("search.mapLoading"));
      return;
    }
    const name = text.trim();
    if (!name) return;
    aladin.gotoObject(name, {
      success: (raDec) => {
        const [ra, dec] = Array.isArray(raDec) ? raDec : aladin.getRaDec();
        onTarget({ ra, dec, label: name });
      },
      error: () => setError(t("search.notFound", { name })),
    });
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
        <button type="submit" className="btn btn-primary">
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

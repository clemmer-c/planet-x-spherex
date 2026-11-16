import { useEffect, useRef } from "react";
import BandLegend from "./BandLegend.jsx";
import { useI18n } from "../i18n/I18n.jsx";

// First-visit welcome: what SPHEREx is, what to look for, and how to start. Shown once (App
// remembers it), and again from the "Welcome" link in the footer.
//
// A real modal dialog: focus moves into it and stays there (Tab wraps), Escape closes it, and
// focus goes back where it was. The landing demo keeps playing behind it.
export default function Welcome({ onClose, onTour }) {
  const { t, rich } = useI18n();
  const dialogRef = useRef(null);
  const startRef = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    document.body.setAttribute("data-modal-open", "welcome");
    startRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...dialogRef.current.querySelectorAll("button, [href], input, select, [tabindex]:not([tabindex='-1'])")].filter(
        (el) => !el.disabled && el.offsetParent !== null,
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.removeAttribute("data-modal-open");
      opener?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-intro" ref={dialogRef}>
        <p className="eyebrow">{t("welcome.eyebrow")}</p>
        <h2 id="welcome-title">{t("welcome.title")}</h2>
        <p id="welcome-intro">{rich("welcome.intro")}</p>
        <ol className="welcome-steps">
          <li>
            <span className="welcome-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.2 2.3 3.3 5 3.3 8s-1.1 5.7-3.3 8c-2.2-2.3-3.3-5-3.3-8S9.8 6.3 12 4z" /></svg>
            </span>
            <div>
              <h3>{t("welcome.s1.title")}</h3>
              <p>{t("welcome.s1.text")}</p>
            </div>
          </li>
          <li>
            <span className="welcome-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><circle cx="7" cy="15" r="2" /><circle cx="17" cy="9" r="2" /><path d="M9 14l6-4" strokeDasharray="2 2" /></svg>
            </span>
            <div>
              <h3>{t("welcome.s2.title")}</h3>
              <p>{t("welcome.s2.text")}</p>
            </div>
          </li>
          <li>
            <span className="welcome-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M3 17c3-8 6-8 9 0s6 8 9 0" /></svg>
            </span>
            <div>
              <h3>{t("welcome.s3.title")}</h3>
              <p>{t("welcome.s3.text")}</p>
            </div>
          </li>
        </ol>
        <BandLegend compact />
        <p className="muted small">{t("welcome.keys")}</p>
        <div className="button-row">
          <button type="button" className="btn btn-primary" onClick={onTour}>
            {t("welcome.tour")}
          </button>
          <button type="button" className="btn btn-ghost" ref={startRef} onClick={onClose}>
            {t("welcome.start")}
          </button>
        </div>
      </div>
    </div>
  );
}

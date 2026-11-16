import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18n.jsx";

// A five-step guided tour: what to look at, which infrared colour, the flipbook, the comparison
// tools, and the measuring and sharing tools under it.
// Each step points at a part of the page (found by selector; the first one that's on screen wins),
// dims the rest, and explains it in two or three sentences. Esc or "Done" closes it; ← → move
// between steps while it's open (the player's own shortcuts are paused, see data-modal-open).
const STEPS = [
  { id: "choose", targets: ['[data-tour="modes"]'], mode: null },
  { id: "colours", targets: ['[data-tour="controls"]'], mode: "spot" },
  { id: "flipbook", targets: [".frame-player .frame-view", '[data-tour="player"]'], mode: "spot" },
  { id: "compare", targets: [".frame-player .view-switch-row", '[data-tour="player"]'], mode: "spot" },
  { id: "tools", targets: [".frame-player .share-bar", ".frame-player .lightcurve", '[data-tour="player"]'], mode: "spot" },
];

function visible(el) {
  if (!el || el.offsetParent === null) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function findTarget(selectors) {
  for (const sel of selectors) {
    const el = [...document.querySelectorAll(sel)].find(visible);
    if (el) return el;
  }
  return null;
}

export default function Tour({ onClose, onNeedMode }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState(null);
  const cardRef = useRef(null);
  const headingRef = useRef(null);
  const current = STEPS[step];

  // Steps 2 and 3 need the flipbook on screen (not the Discovery log or a text page).
  useEffect(() => {
    if (current.mode) onNeedMode?.(current.mode);
  }, [current, onNeedMode]);

  const measure = useCallback(() => {
    const el = findTarget(current.targets);
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [current]);

  // Bring the step's target into view, then follow it as the page scrolls or resizes.
  useLayoutEffect(() => {
    const el = findTarget(current.targets);
    if (el && window.innerWidth < 640) {
      // On a phone the card sits at the bottom of the screen: put the target at the top.
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 12, behavior: "smooth" });
    } else {
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    measure();
    const id = setInterval(measure, 250); // content above can load and shift it
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(id);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [current, measure]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    document.body.setAttribute("data-modal-open", "tour");
    const opener = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && !e.target.closest?.("input,select,textarea")) setStep((s) => Math.min(STEPS.length - 1, s + 1));
      else if (e.key === "ArrowLeft" && !e.target.closest?.("input,select,textarea")) setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.removeAttribute("data-modal-open");
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  // Card placement: below the target if there's room, else above, else pinned to the bottom of
  // the screen; always kept fully on screen.
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const cardH = cardRef.current?.offsetHeight ?? 260;
  let style = { left: 16, right: 16, bottom: 16 };
  if (rect && !narrow) {
    const width = Math.min(380, vw - 32);
    const left = Math.min(Math.max(16, rect.left), vw - width - 16);
    const below = rect.top + rect.height + 14;
    const above = rect.top - 14 - cardH;
    const top = below + cardH + 16 <= vh ? below : above >= 16 ? above : vh - cardH - 16;
    style = { top: Math.max(16, Math.min(top, vh - cardH - 16)), left, width };
  }
  const pad = 6;

  return (
    <div className="tour" role="dialog" aria-modal="false" aria-labelledby="tour-title">
      {rect ? (
        <div
          className="tour-spotlight"
          aria-hidden="true"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className="tour-card" style={style} ref={cardRef}>
        <p className="tour-step muted small">{t("tour.stepOf", { i: step + 1, n: STEPS.length })}</p>
        <h2 id="tour-title" tabIndex={-1} ref={headingRef}>
          {t(`tour.${current.id}.title`)}
        </h2>
        <p>{t(`tour.${current.id}.text`)}</p>
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.id} className={i === step ? "is-on" : undefined} />
          ))}
        </div>
        <div className="button-row">
          {step > 0 && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setStep(step - 1)}>
              {t("tour.back")}
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary btn-small" onClick={() => setStep(step + 1)}>
              {t("tour.next")}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-small" onClick={onClose}>
              {t("tour.done")}
            </button>
          )}
          <button type="button" className="link-button small tour-skip" onClick={onClose}>
            {t("tour.skip")}
          </button>
        </div>
      </div>
    </div>
  );
}

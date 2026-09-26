import { useEffect, useRef } from "react";
import methods from "../content/methods.js";
import about from "../content/about.js";
import { SOURCE_URL, TEAM } from "../data/site.js";
import { richPieces } from "../i18n/core.js";
import { useI18n } from "../i18n/I18n.jsx";

// The Methods and About pages (text in content/methods.js and content/about.js).
const PAGES = { methods, about };

function Rich({ text }) {
  return richPieces(text).map((p, i) => (p.strong ? <strong key={i}>{p.text}</strong> : p.em ? <em key={i}>{p.text}</em> : p.text));
}

export default function InfoPage({ page, onBack }) {
  const { t, lang } = useI18n();
  const content = PAGES[page]?.[lang] ?? PAGES[page]?.en;
  const headingRef = useRef(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [page]);

  if (!content) return null;
  return (
    <article className="info-page">
      <button type="button" className="link-button small info-back" onClick={onBack}>
        ← {t("info.back")}
      </button>
      <h2 tabIndex={-1} ref={headingRef}>
        {content.title}
      </h2>
      <p className="blurb info-lead">{content.lead}</p>
      {page === "methods" && (
        <nav className="info-toc" aria-label={t("info.contents")}>
          {content.sections.map((s) => (
            <a key={s.id} href={`#${page}-${s.id}`}>
              {s.title}
            </a>
          ))}
        </nav>
      )}
      {content.sections.map((s) => {
        if (s.id === "team" && !TEAM.length) return null;
        return (
          <section key={s.id} id={`${page}-${s.id}`} className="info-section">
            <h3>{s.title}</h3>
            {s.id === "team" ? (
              <ul className="team-list">
                {TEAM.map((m) => (
                  <li key={m.name}>
                    <strong>{m.name}</strong>
                    {m.role && <span className="muted"> · {m.role}</span>}
                  </li>
                ))}
              </ul>
            ) : s.items.some((i) => i.term) ? (
              <dl className="info-list">
                {s.items.map((item, k) => (
                  <div key={k}>
                    <dt>{item.term}</dt>
                    <dd>
                      <Rich text={item.text} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : s.items.length > 1 && s.id === "limits" ? (
              <ul className="info-bullets">
                {s.items.map((item, k) => (
                  <li key={k}>
                    <Rich text={item.text} />
                  </li>
                ))}
              </ul>
            ) : (
              s.items.map((item, k) => (
                <p key={k}>
                  <Rich text={item.text} />
                </p>
              ))
            )}
          </section>
        );
      })}
      <p className="info-source">
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          {t("info.source")}
        </a>
      </p>
    </article>
  );
}

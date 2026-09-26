import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { LANGUAGES, localeFor, pickLanguage, richPieces, translate } from "./core.js";
import en from "./en.js";
import es from "./es.js";

// English and Spanish. Pick with the menu in the header, or ?lang=es in the address.
const DICTS = { en, es };
const STORAGE_KEY = "spherex-lang";

const I18nContext = createContext(null);

function savedLanguage() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() =>
    pickLanguage({
      search: typeof window !== "undefined" ? window.location.search : "",
      saved: savedLanguage(),
      navigatorLanguages: typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : [],
    }),
  );

  const setLang = useCallback((code) => {
    setLangState(code);
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      /* private window: just not remembered */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = translate(DICTS, lang, "site.documentTitle");
  }, [lang]);

  const value = useMemo(() => {
    const locale = localeFor(lang);
    const formats = new Map();
    const t = (key, vars) => translate(DICTS, lang, key, vars);
    return {
      lang,
      locale,
      setLang,
      languages: LANGUAGES,
      t,
      // A translation if this language has one, else `fallback` (used for text kept in data files,
      // like the featured objects' descriptions, whose English lives next to the data).
      pick: (key, fallback, vars) => {
        const out = t(key, vars);
        return out === key ? fallback : out;
      },
      // t() with **bold** and _italic_ turned into elements.
      rich: (key, vars) =>
        richPieces(t(key, vars)).map((p, i) =>
          p.strong ? <strong key={i}>{p.text}</strong> : p.em ? <em key={i}>{p.text}</em> : p.text,
        ),
      // Cached Intl.DateTimeFormat for this language, always in UTC (SPHEREx times are UTC).
      dateFmt: (options) => {
        const k = JSON.stringify(options);
        if (!formats.has(k)) formats.set(k, new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }));
        return formats.get(k);
      },
      number: (v, digits) => v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

const FALLBACK = {
  lang: "en",
  locale: "en-US",
  setLang: () => {},
  languages: LANGUAGES,
  t: (key, vars) => translate(DICTS, "en", key, vars),
  pick: (key, fallback) => fallback,
  rich: (key, vars) => translate(DICTS, "en", key, vars),
  dateFmt: (options) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }),
  number: (v, digits) => v.toFixed(digits),
};

export function useI18n() {
  return useContext(I18nContext) ?? FALLBACK;
}

// For code outside components (e.g. the animation exporter): translate in a given language.
export function translateIn(lang, key, vars) {
  return translate(DICTS, lang, key, vars);
}

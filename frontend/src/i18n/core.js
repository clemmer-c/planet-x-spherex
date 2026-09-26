// Translation helpers without React, so they can be tested with node --test (core.test.js).
//
// Each language is a flat dictionary: key -> string or function(vars) -> string. Strings may use
// {name} placeholders. English is the fallback for any key a language doesn't have yet.

export const LANGUAGES = [
  { code: "en", label: "English", locale: "en-US" },
  { code: "es", label: "Español", locale: "es-ES" },
];

export function localeFor(lang) {
  return LANGUAGES.find((l) => l.code === lang)?.locale ?? "en-US";
}

export function translate(dicts, lang, key, vars = {}) {
  const value = dicts[lang]?.[key] ?? dicts.en?.[key];
  if (value == null) return key;
  const text = typeof value === "function" ? value(vars) : value;
  return String(text).replace(/\{(\w+)\}/g, (m, name) => (vars[name] != null ? String(vars[name]) : m));
}

// The language to start in: ?lang= in the address, then what this browser chose last time, then
// the browser's own language.
export function pickLanguage({ search = "", saved = null, navigatorLanguages = [] } = {}) {
  const codes = LANGUAGES.map((l) => l.code);
  const fromUrl = new URLSearchParams(search).get("lang");
  if (codes.includes(fromUrl)) return fromUrl;
  if (codes.includes(saved)) return saved;
  for (const nav of navigatorLanguages) {
    const base = String(nav).slice(0, 2).toLowerCase();
    if (codes.includes(base)) return base;
  }
  return "en";
}

// "**bold**" and "_italic_" in a translated string -> [{ text, strong?, em? }] pieces.
export function richPieces(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|_(.+?)_/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push(m[1] != null ? { text: m[1], strong: true } : { text: m[2], em: true });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// "1.8 hours", "3 days", in the page's language.
export function formatSpan(t, hours) {
  if (!Number.isFinite(hours)) return "";
  const h = Math.abs(hours);
  if (h < 1) return t("time.minutes", { n: Math.max(1, Math.round(h * 60)) });
  if (h < 48) return t("time.hours", { n: h.toFixed(1) });
  return t("time.days", { n: (h / 24).toFixed(1) });
}

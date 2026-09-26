import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import en from "./en.js";
import es from "./es.js";
import { formatSpan, pickLanguage, richPieces, translate } from "./core.js";

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every English key has a Spanish translation with the same placeholders", () => {
  const missing = Object.keys(en).filter((k) => !(k in es));
  assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(en)) {
    assert.deepEqual(placeholders(es[k]), placeholders(v), k);
  }
});

test("Spanish has no keys English lacks, except text kept in data files", () => {
  const extra = Object.keys(es).filter((k) => !(k in en) && !/^(featured|spot|survey)\./.test(k));
  assert.deepEqual(extra, []);
});

// Every t("...") / rich("...") key used in the code exists.
function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(jsx|js)$/.test(name) && !name.endsWith(".test.js") ? [p] : [];
  });
}

test("keys used in the code exist", () => {
  const root = new URL("..", import.meta.url).pathname;
  const used = new Set();
  for (const file of sources(root)) {
    for (const m of readFileSync(file, "utf8").matchAll(/\b(?:t|rich)\(\s*"([a-zA-Z0-9_.\-]+)"/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !(k in en));
  assert.deepEqual(missing, []);
  assert.ok(used.size > 200, `found ${used.size} keys`);
});

test("translate fills placeholders and falls back to English", () => {
  const dicts = { en: { a: "Hi {name}", b: "only English" }, es: { a: "Hola {name}" } };
  assert.equal(translate(dicts, "es", "a", { name: "Ana" }), "Hola Ana");
  assert.equal(translate(dicts, "es", "b"), "only English");
  assert.equal(translate(dicts, "es", "nope"), "nope");
});

test("language choice: link, then saved, then browser", () => {
  assert.equal(pickLanguage({ search: "?lang=es" }), "es");
  assert.equal(pickLanguage({ search: "?lang=xx", saved: "es" }), "es");
  assert.equal(pickLanguage({ navigatorLanguages: ["es-MX", "en"] }), "es");
  assert.equal(pickLanguage({ navigatorLanguages: ["fr-FR"] }), "en");
});

test("rich text pieces", () => {
  assert.deepEqual(richPieces("a **b** _c_ d"), [{ text: "a " }, { text: "b", strong: true }, { text: " " }, { text: "c", em: true }, { text: " d" }]);
});

test("time spans", () => {
  const t = (k, v) => translate({ en }, "en", k, v);
  assert.equal(formatSpan(t, 0.5), "30 minutes");
  assert.equal(formatSpan(t, 1.8), "1.8 hours");
  assert.equal(formatSpan(t, 72), "3.0 days");
});

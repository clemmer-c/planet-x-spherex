import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { I18nProvider } from "./i18n/I18n.jsx";
// Fonts are bundled with the site (no third-party font requests).
// Inter for text; Cormorant stands in for Astralaga until a web licence is in place (see index.css).
import "@fontsource-variable/inter";
import "@fontsource/cormorant/500.css";
import "@fontsource/cormorant/600.css";
import "@fontsource/cormorant/500-italic.css";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);

// Keep pictures on this device for instant replays and repeat visits (public/sw.js).
// Production only: in development it would serve stale code.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* fine: the site works without it */
    });
  });
}

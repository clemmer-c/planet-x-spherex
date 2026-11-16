import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Starfield from "./components/Starfield.jsx";
import ModeSwitch from "./components/ModeSwitch.jsx";
import SkyViewer from "./components/SkyViewer.jsx";
import SpotExplorer from "./components/SpotExplorer.jsx";
import ObjectExplorer from "./components/ObjectExplorer.jsx";
import DiscoveryLog from "./components/DiscoveryLog.jsx";
import Tour from "./components/Tour.jsx";
import InfoPage from "./components/InfoPage.jsx";
import InfoTip from "./components/InfoTip.jsx";
import WavelengthPicker from "./components/WavelengthPicker.jsx";
import BandLegend from "./components/BandLegend.jsx";
import Welcome from "./components/Welcome.jsx";
import { DEFAULT_CHANNEL, channelInfo, isChannel } from "./lib/channels.js";
import { DEFAULT_FIELD_DEG, FIELD_SIZES } from "./api/client.js";
import { bandRangeLabel } from "./lib/bands.js";
import { initialState, openedWithState, takeInitial, writeUrl } from "./lib/urlState.js";
import featuredSpots from "./data/featuredSpots.js";
import { SOURCE_URL } from "./data/site.js";
import { useI18n } from "./i18n/I18n.jsx";

// "color" puts three bands in the red, green and blue channels (see lib/renderers.js); the frame
// list still comes from one band, and the backend finds the matching images in the other two.
// A band is a range of wavelengths; each image shows one narrow slice of it, and the exact slice
// is shown under the picture (components/SpectralReadout.jsx).
// "wl" is the 102-channel picker: one exact wavelength, the nearest image per visit (lib/channels.js).
const BANDS = ["color", "wl", 1, 2, 3, 4, 5, 6];
const GROUPS = ["period", "pass", "all"];
const SPOT_KEYS = { ra: null, dec: null, label: null, spot: null };
const OBJECT_KEYS = { obj: null, naif: null, featured: null, oview: null, at: null };
const VISITED_KEY = "spherex-visited";
const WELCOMED_KEY = "spherex-welcomed";

function welcomedBefore() {
  try {
    return Boolean(localStorage.getItem(WELCOMED_KEY));
  } catch {
    return true; // storage blocked: don't show the welcome on every visit
  }
}

function rememberWelcome() {
  try {
    localStorage.setItem(WELCOMED_KEY, "1");
  } catch {
    /* fine */
  }
}

function firstVisit() {
  try {
    return !localStorage.getItem(VISITED_KEY);
  } catch {
    return false; // storage blocked: don't risk auto-playing on every visit
  }
}

function rememberVisit() {
  try {
    localStorage.setItem(VISITED_KEY, "1");
  } catch {
    /* fine */
  }
}

// What the page opens on: a shared link's view, else the landing demo on a first visit.
function bootState() {
  const s = initialState();
  const target =
    s.ra != null && s.dec != null
      ? (() => {
          const spot = featuredSpots.find((f) => f.id === s.spot);
          return spot ? { ...spot.target, featuredId: spot.id } : { ra: s.ra, dec: s.dec, label: s.label ?? "" };
        })()
      : null;
  const linked = openedWithState();
  const demo = !linked && window.location.hash !== "#admin" && firstVisit();
  const mode = window.location.hash === "#admin" ? "log" : s.mode ?? (demo ? "object" : "spot");
  return {
    mode,
    target,
    band: s.band ?? (demo ? 3 : "color"),
    channel: isChannel(s.ch) ? s.ch : DEFAULT_CHANNEL,
    welcome: !linked && window.location.hash !== "#admin" && !welcomedBefore(),
    group: s.group ?? "period",
    fov: FIELD_SIZES.some((f) => f.value === s.fov) ? s.fov : DEFAULT_FIELD_DEG,
    demo,
    player: { frame: takeInitial("frame"), view: takeInitial("view") },
    object: { obj: s.obj, naif: s.naif, featured: s.featured, oview: s.oview, at: s.at },
  };
}

export default function App() {
  const { t, lang, setLang, languages } = useI18n();
  const [boot] = useState(bootState);
  const [mode, setMode] = useState(boot.mode); // "spot" | "object" | "log" | "methods" | "about"
  const [aladin, setAladin] = useState(null);
  const [target, setTarget] = useState(boot.target);
  const [band, setBand] = useState(boot.band);
  const [channel, setChannel] = useState(boot.channel);
  const [welcome, setWelcome] = useState(boot.welcome);
  const [group, setGroup] = useState(boot.group);
  const [skyOverlay, setSkyOverlay] = useState(null);
  const [footprints, setFootprints] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [fieldDeg, setFieldDeg] = useState(boot.fov);
  const [skyMarkers, setSkyMarkers] = useState([]);
  const [highlightFlag, setHighlightFlag] = useState(null);
  const [demo, setDemo] = useState(boot.demo);
  const [tour, setTour] = useState(false);
  const [demoPicture, setDemoPicture] = useState(null);
  const panelRef = useRef(null);
  const lastMode = useRef(mode === "methods" || mode === "about" ? "spot" : mode);

  const spotBoot = useMemo(() => (boot.mode === "spot" ? boot.player : null), [boot]);
  const objectBoot = useMemo(() => (boot.mode === "object" ? { ...boot.object, ...boot.player } : null), [boot]);

  useEffect(() => {
    if (boot.demo) rememberVisit();
  }, [boot.demo]);

  // "See it in the Discovery log" after sending a flag (components/FlagPanel.jsx).
  useEffect(() => {
    const open = (e) => {
      setHighlightFlag(e.detail?.id ?? null);
      setMode("log");
    };
    window.addEventListener("spherex:open-log", open);
    return () => window.removeEventListener("spherex:open-log", open);
  }, []);

  // The address bar follows the page (lib/urlState.js), so any view can be shared as a link.
  useEffect(() => {
    if (mode !== "methods" && mode !== "about") lastMode.current = mode;
    writeUrl({
      mode: mode === "spot" && !target ? null : mode,
      ...(mode === "spot" ? OBJECT_KEYS : mode === "object" ? SPOT_KEYS : { ...SPOT_KEYS, ...OBJECT_KEYS }),
      ...(mode === "spot" || mode === "object" ? {} : { frame: null, view: null }),
    });
  }, [mode, target]);
  useEffect(() => {
    if (mode !== "spot" && mode !== "object") {
      writeUrl({ band: null, ch: null, group: null, fov: null });
      return;
    }
    writeUrl({
      band: band === "color" ? null : band,
      ch: band === "wl" ? channel : null,
      group: group === "period" ? null : group,
      fov: fieldDeg === DEFAULT_FIELD_DEG ? null : fieldDeg,
    });
  }, [mode, band, channel, group, fieldDeg]);
  useEffect(() => {
    if (mode !== "spot") return;
    writeUrl({
      ra: target?.ra ?? null,
      dec: target?.dec ?? null,
      label: target && !target.featuredId ? target.label || null : null,
      spot: target?.featuredId ?? null,
    });
  }, [mode, target]);
  useEffect(() => {
    writeUrl({ lang: lang === "en" ? null : lang });
  }, [lang]);

  // "Look at it" in the Discovery log: open the flagged patch of sky, with the marked positions on the map.
  function openFlag(flag) {
    const dates = new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
    setBand(flag.band ?? "color");
    setTarget({
      ra: flag.center_ra,
      dec: flag.center_dec,
      label: flag.known_name || flag.target_label || t("app.flaggedSpot"),
      // Label the first and last marks only; the ones in between sit too close to read.
      markers: flag.detections.map((d, i, all) => ({
        ra: d.ra,
        dec: d.dec,
        label: i === 0 || i === all.length - 1 ? t("app.markedAt", { date: dates.format(new Date(d.time)) }) : "",
      })),
    });
    setMode("spot");
  }

  // Picking a spot on the map. On a phone the pictures sit above the map, so bring them into view.
  const pickOnMap = useCallback((next) => {
    setTarget(next);
    if (window.matchMedia?.("(max-width: 960px)").matches) {
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, []);

  function changeMode(next) {
    setMode(next);
    if (next !== "object") setDemo(false);
  }

  function closeWelcome() {
    rememberWelcome();
    setWelcome(false);
  }

  function pickChannel(ch) {
    setChannel(ch);
    setBand("wl");
  }

  function openPage(page) {
    setMode(page);
    setDemo(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // The demo ends when playback stops (the visitor paused, stepped or picked something else).
  const onDemoPlaying = useCallback((playing) => {
    if (!playing) setDemo((d) => (d === "playing" ? false : d));
    else setDemo((d) => (d ? "playing" : d));
  }, []);

  // Escape leaves the big map, the way any full-screen view should.
  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (e) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  // The patch of sky the images on the right cover, outlined on the map.
  const selection = useMemo(
    () => (mode === "spot" && target ? { ra: target.ra, dec: target.dec, sizeDeg: fieldDeg } : null),
    [mode, target, fieldDeg],
  );

  const hint = mode === "spot" ? t("map.hintSpot") : mode === "object" ? t("map.hintObject") : t("map.hintOther");
  const page = mode === "methods" || mode === "about";

  return (
    <>
      <a className="skip-link" href="#main">
        {t("app.skip")}
      </a>
      <Starfield />
      <div className="page">
        <header className="site-header reveal">
          <div className="brand">
            <p className="eyebrow">{t("app.eyebrow")}</p>
            <h1>
              <button type="button" className="home-link" onClick={() => changeMode(lastMode.current)}>
                SPHEREx Star Gazing
              </button>
            </h1>
            <p className="tagline">{t("app.tagline")}</p>
          </div>
          <div className="header-side">
            <div className="header-tools">
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setTour(true)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01" />
                </svg>
                {t("app.tour")}
              </button>
              <label className="lang-select">
                <span className="visually-hidden">{t("app.language")}</span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
                </svg>
                <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t("app.language")}>
                  {languages.map((l) => (
                    <option key={l.code} value={l.code} lang={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ModeSwitch mode={mode} onChange={changeMode} />
          </div>
        </header>

        {demo && mode === "object" && (
          <div className="demo-banner reveal" role="status">
            {demoPicture ? (
              <button
                type="button"
                className="demo-preview"
                onClick={() => panelRef.current?.querySelector(".frame-player:not([hidden]) .frame-view")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                aria-label={t("app.demoJump")}
              >
                <img src={demoPicture.url} alt="" />
                {demoPicture.marker && (
                  <svg viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx={demoPicture.marker.x * 100} cy={demoPicture.marker.y * 100} r="9" />
                  </svg>
                )}
                <span className="demo-time">{demoPicture.time ? demoPicture.time.slice(11, 16) : ""} UTC</span>
              </button>
            ) : (
              <span className="demo-dot" aria-hidden="true" />
            )}
            <p>{t("app.demo")}</p>
            <div className="button-row">
              <button type="button" className="btn btn-primary btn-small" onClick={() => setTour(true)}>
                {t("app.demoTour")}
              </button>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setDemo(false)}>
                {t("app.demoStop")}
              </button>
            </div>
          </div>
        )}

        {page && (
          <main id="main" className="card info-card reveal">
            <InfoPage page={mode} onBack={() => changeMode(lastMode.current)} />
          </main>
        )}

        <main id={page ? undefined : "main"} className={`layout${expanded ? " is-map-expanded" : ""}`} hidden={page}>
          <section
            className={`card map-card reveal${expanded ? " is-expanded" : ""}`}
            style={{ "--delay": "80ms" }}
            aria-label={t("map.label")}
          >
            <SkyViewer
              target={mode === "spot" ? target : null}
              onPick={mode === "spot" ? pickOnMap : undefined}
              onReady={setAladin}
              overlay={mode === "object" ? skyOverlay : null}
              markers={mode === "spot" ? skyMarkers : []}
              footprints={footprints}
              selection={selection}
              hint={hint}
              expanded={expanded}
              onToggleExpand={() => setExpanded((v) => !v)}
            />
          </section>

          <section className="card panel reveal" style={{ "--delay": "160ms" }} ref={panelRef} data-tour="player">
            {mode === "log" && <DiscoveryLog highlightId={highlightFlag} onOpen={openFlag} />}
            <div className="controls" hidden={mode === "log"} data-tour="controls">
              <div className="field field-wide">
                <span className="field-label-row">
                  <label className="field-label" htmlFor="band-select">
                    {t("controls.showIn")}
                  </label>
                  <InfoTip label={t("controls.showInInfoLabel")}>{t("controls.showInInfo")}</InfoTip>
                </span>
                <select
                  id="band-select"
                  value={band}
                  onChange={(e) => setBand(e.target.value === "color" || e.target.value === "wl" ? e.target.value : Number(e.target.value))}
                >
                  {BANDS.map((b) => (
                    <option key={b} value={b}>
                      {b === "color"
                        ? t("controls.colour")
                        : b === "wl"
                          ? t("controls.wavelength", { um: channelInfo(channel).um.toFixed(2) })
                          : t("controls.band", { band: b, range: bandRangeLabel(b) })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <span className="field-label-row">
                  <label className="field-label" htmlFor="group-select">
                    {t("controls.images")}
                  </label>
                  <InfoTip label={t("controls.imagesInfoLabel")}>{t("controls.imagesInfo")}</InfoTip>
                </span>
                <select id="group-select" value={group} onChange={(e) => setGroup(e.target.value)}>
                  {GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {t(`controls.group.${g}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <span className="field-label-row">
                  <label className="field-label" htmlFor="fov-select">
                    {t("controls.fov")}
                  </label>
                  <InfoTip label={t("controls.fovInfoLabel")} align="end">
                    {t("controls.fovInfo")}
                  </InfoTip>
                </span>
                <select id="fov-select" value={fieldDeg} onChange={(e) => setFieldDeg(Number(e.target.value))}>
                  {FIELD_SIZES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {t(`controls.fov.${f.value}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {mode !== "log" && band === "wl" && <WavelengthPicker channel={channel} onChange={setChannel} />}
            {mode !== "log" && (
              <details className="legend-details">
                <summary>{t("legend.summary")}</summary>
                <BandLegend onPick={pickChannel} channel={band === "wl" ? channel : null} />
              </details>
            )}

            {/* Both stay mounted so switching modes doesn't lose your place. */}
            <div hidden={mode !== "spot"}>
              <SpotExplorer
                target={target}
                onTarget={setTarget}
                aladin={aladin}
                band={band}
                setBand={setBand}
                channel={channel}
                group={group}
                size={fieldDeg}
                onFootprints={mode === "spot" ? setFootprints : undefined}
                onMarkers={setSkyMarkers}
                active={mode === "spot"}
                boot={spotBoot}
              />
            </div>
            <div hidden={mode !== "object"}>
              <ObjectExplorer
                band={band}
                setBand={setBand}
                channel={channel}
                group={group}
                size={fieldDeg}
                onSkyChange={setSkyOverlay}
                onFootprints={mode === "object" ? setFootprints : undefined}
                active={mode === "object"}
                boot={objectBoot}
                demo={Boolean(demo)}
                onPlayingChange={onDemoPlaying}
                onPicture={setDemoPicture}
              />
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <nav className="footer-links" aria-label={t("footer.nav")}>
            <button type="button" className="link-button" onClick={() => openPage("methods")}>
              {t("footer.methods")}
            </button>
            <button type="button" className="link-button" onClick={() => openPage("about")}>
              {t("footer.about")}
            </button>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">
              {t("footer.source")}
            </a>
            <button type="button" className="link-button" onClick={() => setTour(true)}>
              {t("app.tour")}
            </button>
            <button type="button" className="link-button" onClick={() => setWelcome(true)}>
              {t("footer.welcome")}
            </button>
          </nav>
          <p>{t("footer.credit")}</p>
          <p>{t("footer.challenge")}</p>
        </footer>
      </div>
      {welcome && !tour && (
        <Welcome
          onClose={closeWelcome}
          onTour={() => {
            closeWelcome();
            setTour(true);
          }}
        />
      )}
      {tour && (
        <Tour
          onClose={() => setTour(false)}
          onNeedMode={(m) => {
            if (mode !== "spot" && mode !== "object") changeMode(m);
          }}
        />
      )}
    </>
  );
}

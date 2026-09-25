import { useEffect, useMemo, useState } from "react";
import Starfield from "./components/Starfield.jsx";
import ModeSwitch from "./components/ModeSwitch.jsx";
import SkyViewer from "./components/SkyViewer.jsx";
import SpotExplorer from "./components/SpotExplorer.jsx";
import ObjectExplorer from "./components/ObjectExplorer.jsx";
import DiscoveryLog from "./components/DiscoveryLog.jsx";
import { DEFAULT_FIELD_DEG, FIELD_SIZES } from "./api/client.js";
import { bandRangeLabel } from "./lib/bands.js";

// "color" puts three bands in the red, green and blue channels (see lib/renderers.js); the frame
// list still comes from one band, and the backend finds the matching images in the other two.
// A band is a range of wavelengths; each image shows one narrow slice of it, and the exact slice
// is shown under the picture (components/SpectralReadout.jsx).
const BANDS = [
  { value: "color", label: "Colour · bands 5, 3, 1" },
  ...[1, 2, 3, 4, 5, 6].map((b) => ({ value: b, label: `Band ${b} · one slice of ${bandRangeLabel(b)}` })),
];

const GROUPS = [
  { value: "period", label: "One every few days" },
  { value: "pass", label: "One per 6-month sky pass" },
  { value: "all", label: "Every image" },
];

export default function App() {
  const [mode, setMode] = useState(() => (window.location.hash === "#admin" ? "log" : "spot")); // "spot" | "object" | "log"
  const [aladin, setAladin] = useState(null);
  const [target, setTarget] = useState(null);
  const [band, setBand] = useState("color");
  const [group, setGroup] = useState("period");
  const [skyOverlay, setSkyOverlay] = useState(null);
  const [footprints, setFootprints] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [fieldDeg, setFieldDeg] = useState(DEFAULT_FIELD_DEG);
  const [skyMarkers, setSkyMarkers] = useState([]);
  const [highlightFlag, setHighlightFlag] = useState(null);

  // "See it in the Discovery log" after sending a flag (components/FlagPanel.jsx).
  useEffect(() => {
    const open = (e) => {
      setHighlightFlag(e.detail?.id ?? null);
      setMode("log");
    };
    window.addEventListener("spherex:open-log", open);
    return () => window.removeEventListener("spherex:open-log", open);
  }, []);

  // "Look at it" in the Discovery log: open the flagged patch of sky, with the marked positions on the map.
  function openFlag(flag) {
    const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
    setBand(flag.band ?? "color");
    setTarget({
      ra: flag.center_ra,
      dec: flag.center_dec,
      label: flag.known_name || flag.target_label || "Flagged spot",
      // Label the first and last marks only; the ones in between sit too close to read.
      markers: flag.detections.map((d, i, all) => ({
        ra: d.ra,
        dec: d.dec,
        label: i === 0 || i === all.length - 1 ? `Marked ${dates.format(new Date(d.time))} UTC` : "",
      })),
    });
    setMode("spot");
  }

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

  const hint = useMemo(
    () =>
      mode === "spot"
        ? "Click to pick a spot, drag to move around. The box is the patch the images show."
        : mode === "object"
          ? "The line is the object's path through SPHEREx's images."
          : "Drag to move around the sky.",
    [mode],
  );

  return (
    <>
      <Starfield />
      <div className="page">
        <header className="site-header reveal">
          <div className="brand">
            <p className="eyebrow">NASA SPHEREx · near-infrared all-sky survey</p>
            <h1>SPHEREx Star Gazing</h1>
            <p className="tagline">
              Flip through real space-telescope images of the same patch of sky and watch what moves.
            </p>
          </div>
          <ModeSwitch mode={mode} onChange={setMode} />
        </header>

        <main className={`layout${expanded ? " is-map-expanded" : ""}`}>
          <section
            className={`card map-card reveal${expanded ? " is-expanded" : ""}`}
            style={{ "--delay": "80ms" }}
            aria-label="Sky map"
          >
            <SkyViewer
              target={mode === "spot" ? target : null}
              onPick={mode === "spot" ? setTarget : undefined}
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

          <section className="card panel reveal" style={{ "--delay": "160ms" }}>
            {mode === "log" && <DiscoveryLog highlightId={highlightFlag} onOpen={openFlag} />}
            <div className="controls" hidden={mode === "log"}>
              <label className="field field-wide">
                <span className="field-label">Show in</span>
                <select
                  value={band}
                  onChange={(e) => setBand(e.target.value === "color" ? "color" : Number(e.target.value))}
                >
                  {BANDS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Images</span>
                <select value={group} onChange={(e) => setGroup(e.target.value)}>
                  {GROUPS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Field of view</span>
                <select value={fieldDeg} onChange={(e) => setFieldDeg(Number(e.target.value))}>
                  {FIELD_SIZES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Both stay mounted so switching modes doesn't lose your place. */}
            <div hidden={mode !== "spot"}>
              <SpotExplorer
                target={target}
                onTarget={setTarget}
                aladin={aladin}
                band={band}
                setBand={setBand}
                group={group}
                size={fieldDeg}
                onFootprints={mode === "spot" ? setFootprints : undefined}
                onMarkers={setSkyMarkers}
              />
            </div>
            <div hidden={mode !== "object"}>
              <ObjectExplorer
                band={band}
                setBand={setBand}
                group={group}
                size={fieldDeg}
                onSkyChange={setSkyOverlay}
                onFootprints={mode === "object" ? setFootprints : undefined}
              />
            </div>
          </section>
        </main>

        <footer className="site-footer">
          <p>
            Images: SPHEREx Quick Release data from NASA/IPAC Infrared Science Archive (IRSA). This publication
            makes use of data products from the Spectro-Photometer for the History of the Universe, Epoch of
            Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory and
            the California Institute of Technology, and is funded by the National Aeronautics and Space
            Administration.
          </p>
          <p>Built for the 2026 NASA Space Apps Challenge, "Planet X and SPHEREx".</p>
        </footer>
      </div>
    </>
  );
}

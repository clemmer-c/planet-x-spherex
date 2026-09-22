import { useEffect, useMemo, useState } from "react";
import Starfield from "./components/Starfield.jsx";
import ModeSwitch from "./components/ModeSwitch.jsx";
import SkyViewer from "./components/SkyViewer.jsx";
import SpotExplorer from "./components/SpotExplorer.jsx";
import ObjectExplorer from "./components/ObjectExplorer.jsx";
import { CUTOUT_SIZE_DEG } from "./api/client.js";

// "color" puts three bands in the red, green and blue channels (see lib/renderers.js); the frame
// list still comes from one band, and the backend finds the matching images in the other two.
const BANDS = [
  { value: "color", label: "Colour · bands 5, 3, 1" },
  { value: 1, label: "Band 1 · 0.75–1.09 µm" },
  { value: 2, label: "Band 2 · 1.10–1.62 µm" },
  { value: 3, label: "Band 3 · 1.63–2.41 µm" },
  { value: 4, label: "Band 4 · 2.42–3.82 µm" },
  { value: 5, label: "Band 5 · 3.83–4.41 µm" },
  { value: 6, label: "Band 6 · 4.42–5.00 µm" },
];

const GROUPS = [
  { value: "period", label: "One every few days" },
  { value: "pass", label: "One per 6-month sky pass" },
  { value: "all", label: "Every image" },
];

export default function App() {
  const [mode, setMode] = useState("spot"); // "spot" | "object"
  const [aladin, setAladin] = useState(null);
  const [target, setTarget] = useState(null);
  const [band, setBand] = useState("color");
  const [group, setGroup] = useState("period");
  const [skyOverlay, setSkyOverlay] = useState(null);
  const [footprints, setFootprints] = useState([]);
  const [expanded, setExpanded] = useState(false);

  // Escape leaves the big map, the way any full-screen view should.
  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (e) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  // The patch of sky the images on the right cover, outlined on the map.
  const selection = useMemo(
    () => (mode === "spot" && target ? { ra: target.ra, dec: target.dec, sizeDeg: CUTOUT_SIZE_DEG } : null),
    [mode, target],
  );

  const hint = useMemo(
    () =>
      mode === "spot"
        ? "Click to pick a spot, drag to move around. The box is the patch the images show."
        : "The line is the object's path through SPHEREx's images.",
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
              footprints={footprints}
              selection={selection}
              hint={hint}
              expanded={expanded}
              onToggleExpand={() => setExpanded((v) => !v)}
            />
          </section>

          <section className="card panel reveal" style={{ "--delay": "160ms" }}>
            <div className="controls">
              <label className="field">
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
            </div>

            {/* Both stay mounted so switching modes doesn't lose your place. */}
            <div hidden={mode !== "spot"}>
              <SpotExplorer
                target={target}
                onTarget={setTarget}
                aladin={aladin}
                band={band}
                group={group}
                onFootprints={mode === "spot" ? setFootprints : undefined}
              />
            </div>
            <div hidden={mode !== "object"}>
              <ObjectExplorer
                band={band}
                setBand={setBand}
                group={group}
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

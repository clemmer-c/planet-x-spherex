import { useState } from "react";
import SkyViewer from "./components/SkyViewer.jsx";
import SearchBar from "./components/SearchBar.jsx";
import SpotExplorer from "./components/SpotExplorer.jsx";
import ObjectExplorer from "./components/ObjectExplorer.jsx";
import { formatRaDec } from "./lib/coords.js";

const BANDS = [
  { value: 1, label: "Band 1 (0.75-1.09 µm)" },
  { value: 2, label: "Band 2 (1.10-1.62 µm)" },
  { value: 3, label: "Band 3 (1.63-2.41 µm)" },
  { value: 4, label: "Band 4 (2.42-3.82 µm)" },
  { value: 5, label: "Band 5 (3.83-4.41 µm)" },
  { value: 6, label: "Band 6 (4.42-5.00 µm)" },
];

const GROUPS = [
  { value: "period", label: "One per planning period (a few days apart)" },
  { value: "pass", label: "One per sky pass (about 6 months apart)" },
  { value: "all", label: "Every image" },
];

export default function App() {
  const [mode, setMode] = useState("spot"); // "spot" | "object"
  const [aladin, setAladin] = useState(null);
  const [target, setTarget] = useState(null);
  const [band, setBand] = useState(3);
  const [group, setGroup] = useState("period");
  const [skyOverlay, setSkyOverlay] = useState(null);

  function changeMode(next) {
    setMode(next);
  }

  return (
    <main className="app">
      <header>
        <h1>planet-x-spherex</h1>
        <div className="mode-switch" role="tablist" aria-label="What to look at">
          <button type="button" role="tab" aria-selected={mode === "spot"} onClick={() => changeMode("spot")}>
            Spot on the sky
          </button>
          <button type="button" role="tab" aria-selected={mode === "object"} onClick={() => changeMode("object")}>
            Comet or asteroid
          </button>
        </div>
        {mode === "spot" && <SearchBar aladin={aladin} onTarget={setTarget} />}
        <label>
          Band{" "}
          <select value={band} onChange={(e) => setBand(Number(e.target.value))}>
            {BANDS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Show{" "}
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            {GROUPS.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <SkyViewer
        target={mode === "spot" ? target : null}
        onPick={mode === "spot" ? setTarget : undefined}
        onReady={setAladin}
        overlay={mode === "object" ? skyOverlay : null}
      />

      {/* Both stay mounted so switching modes doesn't lose your place. */}
      <div>
        <div hidden={mode !== "spot"}>
          <SpotExplorer target={target} band={band} group={group} />
        </div>
        <div hidden={mode !== "object"}>
          <ObjectExplorer band={band} setBand={setBand} group={group} onSkyChange={setSkyOverlay} />
        </div>
      </div>

      <p className="status" aria-live="polite">
        {mode === "spot" && target && formatRaDec(target)}
      </p>
    </main>
  );
}

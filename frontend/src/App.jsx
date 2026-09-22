import { useState } from "react";
import SkyViewer from "./components/SkyViewer.jsx";
import SearchBar from "./components/SearchBar.jsx";
import FramePlayer from "./components/FramePlayer.jsx";
import useFrames from "./hooks/useFrames.js";
import { formatRaDec } from "./lib/coords.js";

const BANDS = [
  { value: 1, label: "Band 1 (0.75-1.09 µm)" },
  { value: 2, label: "Band 2 (1.10-1.62 µm)" },
  { value: 3, label: "Band 3 (1.63-2.41 µm)" },
  { value: 4, label: "Band 4 (2.42-3.82 µm)" },
  { value: 5, label: "Band 5 (3.83-4.41 µm)" },
  { value: 6, label: "Band 6 (4.42-5.00 µm)" },
];

export default function App() {
  const [aladin, setAladin] = useState(null);
  const [target, setTarget] = useState(null);
  const [band, setBand] = useState(1);
  const { frames, loading, error } = useFrames(target, band);

  return (
    <main className="app">
      <header>
        <h1>planet-x-spherex</h1>
        <SearchBar aladin={aladin} onTarget={setTarget} />
        <label>
          Band{" "}
          <select value={band} onChange={(e) => setBand(Number(e.target.value))}>
            {BANDS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <SkyViewer target={target} onPick={setTarget} onReady={setAladin} />

      <div>
        {!target && <p>Search for an object or click the sky map to pick a spot.</p>}
        {target && frames.length > 0 && <FramePlayer frames={frames} target={target} />}
      </div>

      <p className="status" aria-live="polite">
        {target && formatRaDec(target)}
        {loading && " · Searching SPHEREx images..."}
        {error && ` · ${error}`}
        {target && !loading && !error && ` · ${frames.length} images found`}
      </p>
    </main>
  );
}

# SPHEREx Star Gazing (planet-x-spherex)

A public web tool for browsing NASA SPHEREx sky images and seeing how the sky changes over time.
Built for the 2026 NASA Space Apps Challenge, "Planet X and SPHEREx".

Two ways to explore:

- **Spot on the sky**: click the map, type coordinates, or type a star/galaxy name. The site finds every
  SPHEREx image of that spot and plays them in time order, like an astronomer's blink comparator.
  Anything that moves or changes brightness stands out.
- **Comet or asteroid**: type a solar-system object (or pick a featured one: 3I/ATLAS, Pluto, Neptune,
  Ceres, Eros). Follow it across a year of SPHEREx images, or hold one patch of sky still and watch it move.

Images are shown in colour by default, made from three of SPHEREx's six infrared bands: band 5 as red,
band 3 as green, band 1 as blue. Red means cooler and dustier, blue means hotter. Any single band can be
picked instead. The sky map behind it all is Aladin Lite on the DSS colored survey, with each SPHEREx
image outlined the way IRSA's own viewer shows them.

## Repo layout

```
planet-x-spherex/
├── backend/          Python (FastAPI). Talks to IRSA, fetches small cutouts, turns FITS into PNG
│   ├── app/
│   │   ├── main.py       app setup, CORS, routers
│   │   ├── config.py     settings read from environment variables
│   │   ├── models.py     response shapes (Frame, FrameList)
│   │   ├── routers/      HTTP endpoints: /api/frames, /api/cutout.png, /api/color.png, /api/objects/frames,
│   │   │                 /api/frame-info, /api/color/info, /api/photometry, /api/known,
│   │   │                 /api/reference, /api/diff.png, /api/changes, /api/flags
│   │   ├── irsa.py       all IRSA requests: concurrency cap and retries
│   │   ├── loader.py     fetch one cutout, cache it, turn it into an image array
│   │   └── services/     pure logic: SIA, MOST, grouping, colour, FITS rendering, cache
│   └── tests/
├── frontend/         React + Vite. Sky viewer (Aladin Lite), search, time slider, frame player
│   └── src/
│       ├── api/          calls to our backend
│       ├── components/   SkyViewer, FramePlayer, SpotExplorer, ObjectExplorer, searches
│       ├── data/         featured objects
│       ├── hooks/        useFrames, useObjectTrack
│       └── lib/          coordinate parsing, sky geometry for tracking
├── docs/             architecture, data-source notes, roadmap
└── .github/workflows CI: backend tests, frontend tests and build
```

## Running locally

You need Python 3.11+ and Node 20+.

Backend (port 8000):

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload    # add --env-file .env to use your own settings
```

Frontend (port 5173, sends `/api` requests to the backend):

```bash
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173.

## Deploying

The site runs as one Docker service on Render's free plan (`Dockerfile`, `render.yaml`). Step-by-step setup,
including keeping it awake: [docs/deploy.md](docs/deploy.md).

## Tests

```bash
cd backend && python -m pytest
cd frontend && npm test
```

## Data credit

This publication makes use of data products from the Spectro-Photometer for the History of the Universe,
Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory
and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration.

SPHEREx Quick Release DOIs: QR2 10.26131/IRSA652, QR3 10.26131/IRSA662. Data served by NASA/IPAC Infrared
Science Archive (IRSA).

See `docs/` for how the pieces fit together and what is planned next.

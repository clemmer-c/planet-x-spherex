# planet-x-spherex

A public web tool for browsing NASA SPHEREx sky images and seeing how the sky changes over time.
Built for the 2026 NASA Space Apps Challenge, "Planet X and SPHEREx".

Pick a spot on the sky (click it, type coordinates, or type an object name). The site finds every
SPHEREx image that covers that spot and plays them in time order, like an astronomer's blink comparator.
Anything that moves or changes brightness between images stands out.

## Repo layout

```
planet-x-spherex/
├── backend/          Python (FastAPI). Talks to IRSA, fetches small cutouts, turns FITS into PNG
│   ├── app/
│   │   ├── main.py       app setup, CORS, routers
│   │   ├── config.py     settings read from environment variables
│   │   ├── models.py     response shapes (Frame, FrameList)
│   │   ├── routers/      HTTP endpoints: /api/frames, /api/cutout.png, /api/objects
│   │   └── services/     pure logic: SIA queries, cutout URLs, FITS rendering, MOST, cache
│   └── tests/
├── frontend/         React + Vite. Sky viewer (Aladin Lite), search, time slider, frame player
│   └── src/
│       ├── api/          calls to our backend
│       ├── components/   SkyViewer, SearchBar, TimeSlider, FramePlayer
│       ├── hooks/        useFrames (loading state for a search)
│       └── lib/          coordinate parsing and other helpers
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

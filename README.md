# SPHEREx Star Gazing (planet-x-spherex)

A public web tool for browsing NASA SPHEREx sky images and seeing how the sky changes over time.
Built for the 2026 NASA Space Apps Challenge, "Planet X and SPHEREx".

**Live site: https://spherex-star-gazing.onrender.com** · 30-second demo video: see
[tools/demo-video](tools/demo-video/README.md) · How it works: the site's **Methods** page
(`frontend/src/content/methods.js`) · AI use: the site's **About** page.

What you can do there:

- **Watch things move.** Real SPHEREx images of one patch of sky, played in time order like
  Clyde Tombaugh's blink comparator. "What changed" subtracts the usual sky so only changes are left,
  and known asteroids and comets are labelled automatically.
- **See 102 colours.** The Spectrum panel measures a star, brown dwarf, asteroid or comet at every
  wavelength SPHEREx saw, with markers for water, methane, ice, CO and CO₂. On 3I/ATLAS it shows the
  carbon dioxide gas around the comet.
- **Track brightness over time**, flag moving objects for a public **Discovery log**, and **share**
  any view as a link, GIF or video.
- **Compare and zoom.** Blink two dates automatically or swipe between them; zoom up to 16× with a
  pinch, Ctrl + scroll or the + − buttons, and drag to pan. Frames are lined up on the stars to a
  fraction of a pixel, known asteroids are tracked across the sequence with motion arrows, and
  single bands can be drawn in grey or the Inferno colour map.
- **Pick any of the 102 wavelength channels**: for each visit the site shows the picture taken
  closest to that wavelength and says how close it was. A band legend explains what shows up where.
- **In English and Spanish**, with a welcome screen, a five-step guided tour, tooltips, keyboard
  shortcuts (← → step, space play/pause, B blink, + − zoom) and screen-reader descriptions of motion.
- **Fast on free hosting**: pictures are decoded ahead of time and drawn on a canvas; the server
  shares simultaneous requests for the same picture and keeps finished ones in memory; a service
  worker keeps every picture on the visitor's device for instant replays.

Two ways to explore:

- **Spot on the sky**: click the map, type coordinates, or type a star/galaxy name. The site finds every
  SPHEREx image of that spot and plays them in time order, like an astronomer's blink comparator.
  Anything that moves or changes brightness stands out.
- **Comet or asteroid**: type a solar-system object (or pick a featured one: 3I/ATLAS, Pluto, Neptune,
  Ceres, Eros). Follow it across a year of SPHEREx images, or hold one patch of sky still and watch it move.

Images are shown in colour by default, made from three of SPHEREx's six infrared bands: band 5 as red,
band 3 as green, band 1 as blue. Red means brighter at longer wavelengths (dust, cool objects), blue-white
brighter at shorter ones; colours compare bands, not temperatures. Any single band can be picked instead. The sky map behind it all is Aladin Lite on the DSS colored survey, with each SPHEREx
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
│       ├── components/   SkyViewer, FramePlayer, Spectrum, LightCurve, ShareBar, Tour, InfoPage, ...
│       ├── content/      the Methods and About pages (English and Spanish)
│       ├── data/         featured objects and stars, site links (data/site.js)
│       ├── hooks/        useFrames, useObjectTrack
│       ├── i18n/         English and Spanish text (en.js, es.js) and the language switch
│       └── lib/          coordinates, tracking, spectrum planning, animation export, address-bar state
├── tools/demo-video/ how the 30-second demo video is made from the site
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

## Adding a language

Copy `frontend/src/i18n/es.js`, translate the values (keep the `{placeholders}`), add the language to
`LANGUAGES` in `i18n/core.js` and to `DICTS` in `i18n/I18n.jsx`, and add its version of the Methods and
About pages in `src/content/`. `npm test` fails if any key is missing.

## Data credit

This publication makes use of data products from the Spectro-Photometer for the History of the Universe,
Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory
and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration.

Images come from SPHEREx Data Release 1 and Quick Release 3 (IRSA retired the Quick Release 2 search in
November 2026). Quick Release DOIs: QR2 10.26131/IRSA652, QR3 10.26131/IRSA662. Data served by NASA/IPAC
Infrared Science Archive (IRSA).

See `docs/` for how the pieces fit together and what is planned next.

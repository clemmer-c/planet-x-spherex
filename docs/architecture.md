# Architecture

```
Browser (React + Vite)                 Our backend (FastAPI)                 NASA/IPAC IRSA
─────────────────────────              ──────────────────────                ───────────────
SearchBar ── name ──► Aladin Lite ─► CDS Sesame (name → RA/Dec)
SkyViewer (Aladin Lite, DSS colored background; image outlines and the selected area drawn on top)
   │ click / search gives RA, Dec  (a drag pans instead)
   ▼
useFrames ── GET /api/frames ────────► routers/frames.py
                                        services/sia.py builds query ───────► SIA v2 (spherex_dr1 + spherex_qr3, merged)
                                        parses CSV, sorts by time ◄──────────  table of image URLs
FramePlayer ◄── frame list
   │ lib/frameCache.js downloads and decodes the whole sequence ahead (nearest frames first);
   │ SkyCanvas draws the frame on a <canvas> with zoom/pan; public/sw.js keeps pictures on the device
   ▼
   GET /api/cutout.png ───────────────► routers/cutouts.py
   (one band, grey)                     loader.py (only SPHEREx URLs) ───────► image.fits?center=..&size=..
                                        services/cache.py (disk)       ◄──────  small FITS cutout
                                        (simultaneous requests share one download)
                                        services/fits_render.py
                                        (subtract ZODI, north up, stretch, PNG)
                                        services/align.py: with align_to, line the frame up
                                        with the sequence's first frame on the stars
                                        services/pngcache.py: finished PNGs in memory, ETags,
                                        identical requests share one render
   ◄── PNG ─────────────────────────────

   GET /api/color.png ────────────────► routers/color.py
   (three bands, colour)                SIA once for all six bands (cached a day)
                                        services/color.py picks one frame per band near this date
                                        three cutouts through loader.py, in parallel
                                        compose_rgb: level each band, stretch the three together
   ◄── PNG ─────────────────────────────

"Comet or asteroid" mode
ObjectSearch ── GET /api/objects/frames ► routers/objects.py
  (name, or NAIF ID                     services/most.py ──────────────────► MOST (catalog=spherex)
   from the pick list)                  parses IPAC table ◄─────────────────  images + predicted positions
                                        (cached a day)                        (via JPL Horizons orbits)
ObjectExplorer
  follow view: cutout centered on the object in each frame
  fixed view:  cutout centered on one spot; lib/tracking.js picks the frames where the object stays in
               the field and projects its position to draw the ring
```

All IRSA requests go through `app/irsa.py` (max 6 at once, retries on 503 "Server busy").

## Why a backend at all

SPHEREx images are FITS files: ~70 MB each, floating-point data, 6 extensions. Browsers can't display them.
The backend asks IRSA for a small cutout, converts it to PNG, and caches it. The browser never talks to
IRSA directly, which avoids CORS problems and lets us cache.

## Why three bands make a colour picture

SPHEREx's six bands are all infrared, so none of them is a colour the eye knows. Putting three of
them in the red, green and blue channels (longest wavelength to red) gives a picture that can be
read at a glance: red is cooler and dustier, blue is hotter. The six bands are six separate
detectors and a patch of sky crosses them a day or two apart, which is nothing for stars but plenty
for an asteroid - so a moving object shows up in one colour only, which turns out to be a good way
to spot it. `services/color.py` has the details.

## Why Aladin Lite

It is a sky map built for astronomy: sky coordinates, projections, name lookup, catalog overlays. Building
that on a general map library would take most of the hackathon.

## Deployment

One Docker image (see `Dockerfile`): Node builds the frontend, then the Python stage runs FastAPI, which
serves the API under `/api` and the built site at `/`. One address, no CORS setup. Hosted on Render's free
plan via `render.yaml`; an UptimeRobot check every 5 minutes keeps it awake. Details in `docs/deploy.md`.

Cutouts from IRSA are ~5.8 MB, 83% of it the PSF cube, which we don't use. The cache stores a slim copy
(IMAGE, FLAGS, ZODI, ~0.5 MB) and is capped (`CACHE_MAX_MB`), evicting the least recently used files.

# Architecture

```
Browser (React + Vite)                 Our backend (FastAPI)                 NASA/IPAC IRSA
─────────────────────────              ──────────────────────                ───────────────
SearchBar ── name ──► Aladin Lite ─► CDS Sesame (name → RA/Dec)
SkyViewer (Aladin Lite, 2MASS background)
   │ click / search gives RA, Dec
   ▼
useFrames ── GET /api/frames ────────► routers/frames.py
                                        services/sia.py builds query ───────► SIA v2 (COLLECTION=spherex_qr2)
                                        parses CSV, sorts by time ◄──────────  table of image URLs
FramePlayer ◄── frame list
   │ one <img> per frame
   ▼
   GET /api/cutout.png ───────────────► routers/cutouts.py
                                        services/cutout.py (only SPHEREx URLs) ► image.fits?center=..&size=..
                                        services/cache.py (disk)       ◄──────  small FITS cutout
                                        services/fits_render.py
                                        (subtract ZODI, stretch, PNG)
   ◄── PNG ─────────────────────────────
```

## Why a backend at all

SPHEREx images are FITS files: ~70 MB each, floating-point data, 6 extensions. Browsers can't display them.
The backend asks IRSA for a small cutout, converts it to PNG, and caches it. The browser never talks to
IRSA directly, which avoids CORS problems and lets us cache.

## Why Aladin Lite

It is a sky map built for astronomy: sky coordinates, projections, name lookup, catalog overlays. Building
that on a general map library would take most of the hackathon.

## Deployment (to decide later)

- Frontend: static files from `npm run build` on Vercel, Netlify, or GitHub Pages. Set `VITE_API_BASE`.
- Backend: small container on Fly.io, Render, or a VM. Needs a writable disk for the cutout cache.
  Set `CORS_ORIGINS` to the frontend URL.

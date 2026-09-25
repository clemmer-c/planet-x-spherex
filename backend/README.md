# Backend

FastAPI service between the website and IRSA. It finds SPHEREx images, fetches small cutouts
instead of the full ~70 MB files, and turns FITS data into PNG images a browser can show.

## Run

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload                   # uses defaults
uvicorn app.main:app --reload --env-file .env   # or with your own settings (copy .env.example)
```

Interactive API docs: http://localhost:8000/docs

## Endpoints

| Endpoint | What it does | Status |
|---|---|---|
| `GET /api/health` | Liveness check | done |
| `GET /api/frames?ra=&dec=&radius=&band=&group=` | SPHEREx images covering a spot, oldest first (IRSA SIA v2). `group` = `period` (default, one per planning period), `pass` (one per sky pass) or `all` | done, tested on live IRSA |
| `GET /api/scale?url=&ra=&dec=&size=` | Brightness limits (`vmin`, `vmax`) measured on one frame, to reuse for the whole sequence | done |
| `GET /api/cutout.png?url=&ra=&dec=&size=&stretch=&vmin=&vmax=&subtract_zodi=&north_up=` | PNG cutout of one image, north up. 404 if the image doesn't actually cover the target | done, tested on live IRSA |
| `GET /api/frame-info?url=&ra=&dec=&size=` | The exact wavelength (and slice width) one image saw at the spot, read from its WCS-WAVE table. Reuses the picture's cached cutout | done, tested on live IRSA |
| `GET /api/color/info?ra=&dec=&mjd=&bands=&size=` | For one colour frame: each channel's band, date and exact wavelength, and the hours between the three exposures | done, tested on live IRSA |
| `GET /api/photometry?url=&ra=&dec=&cra=&cdec=&size=` | Brightness at (ra, dec) in one image: flux (mJy), error, AB magnitude, wavelength, or `saturated` | done, tested on live IRSA |
| `GET /api/known?ra=&dec=&mjd=&size=` | Known asteroids, comets and planets in a picture (SkyBoT), with picture positions and JPL links | done, tested live |
| `GET /api/reference?ra=&dec=&band=&size=` | Gather the "usual sky" of a spot from up to 25 frames over every visit | done, tested on live IRSA |
| `GET /api/diff.png?url=&ra=&dec=&mjd=&ref=&size=` | One frame minus the usual sky: orange brighter, blue fainter | done, tested on live IRSA |
| `GET /api/changes?url=&ra=&dec=&mjd=&ref=&size=` | Leftover spots in one frame, matched against known objects | done, tested live |
| `POST /api/flags`, `GET /api/flags`, `GET /api/flags/{id}` | Visitors' flags and the public Discovery log | done |
| `GET /api/flags/admin/all`, `POST /api/flags/{id}/moderate` | Moderation (header `X-Admin-Token`) | done |
| `GET /api/prewarm` | Progress of the background cache warm-up of the featured objects (see `app/services/prewarm.py`) | done |
| `GET /api/objects/frames?name=\|naif_id=&band=&group=` | SPHEREx images of a comet, asteroid or planet (IRSA MOST), each with the object's predicted position, distance from Sun and Earth, and predicted brightness. 409 with `matches` when a name is ambiguous, 404 when unknown, 504 when MOST doesn't answer in time | done, tested on live IRSA |

`size` (cutout width) can be 0.25, 0.5 or 1 degree (`MAX_CUTOUT_SIZE_DEG`, default 1.0).

## Code layout

- `app/services/` is pure logic (no FastAPI, no network), so it is quick to test.
- `app/routers/` holds the HTTP endpoints; they call IRSA and then the services.
- `app/irsa.py`: every IRSA request goes through `irsa_get`, which caps concurrent requests (6) and retries
  IRSA's occasional "503 Server busy, retry later" with backoff.
- The cutout endpoint only accepts `https://irsa.ipac.caltech.edu/ibe/data/spherex/...` image URLs,
  so the server can't be used to fetch arbitrary addresses.

## Things to know about the data

- Cutouts include the zodiacal light model (`ZODI` extension). We subtract it by default because it
  changes through the year and would otherwise make every frame look different.
- SPHEREx uses linear variable filters: the wavelength changes across each detector. Two frames of the
  same spot in the same band can be at slightly different wavelengths, so some brightness change between
  frames is expected even for a star that isn't varying. Movement is the more reliable signal.
- For a blink sequence, pass the same `vmin`/`vmax` to every frame so brightness doesn't flicker.
- SPHEREx's orientation on the sky changes between passes (about 193° at our test spot). Cutouts are
  resampled onto a north-up, east-left grid (`north_up=true`, the default) so stars stay put between frames.
  We ask IRSA for a cutout 1.45x wider than requested so the rotated corners are filled.
- SIA sometimes lists an image whose pixels just miss the target. IRSA then answers the cutout request
  with 422 "Arrays do not overlap"; we return 404 and the frontend skips that frame.
- Pixels flagged as detector defects (dead, hot, cold, phantom, missing data) are replaced by the median of
  their neighbours. Cosmic rays are *not* removed: their flags are also set on real bright and moving objects,
  and SPHEREx's large pixels make real stars look just as sharp as cosmic rays (details in
  `app/services/fits_render.py`). The UI explains how to tell them apart instead.

## Moving objects (MOST)

- MOST asks JPL Horizons for the orbit and returns every SPHEREx image covering the object, all six detectors.
  Its predicted positions agree with JPL Horizons to within 5 arcseconds (less than one pixel), checked for
  3I/ATLAS and Ceres.
- A first search takes 5-25 seconds; results are cached on disk for a day (`MOST_CACHE_S`).
- Names: "3I" or "C/2025 N1" work, "3I/ATLAS" doesn't. "Ceres" is ambiguous in Horizons but has only one real
  candidate, so we retry with its ID automatically. "Pluto" returns a pick list (planet, asteroid-catalog entry,
  barycenter).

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
| `GET /api/objects/{name}/frames` | Images of a named comet/asteroid (IRSA MOST) | milestone 2, returns 501 |

## Code layout

- `app/services/` is pure logic (no FastAPI, no network), so it is quick to test.
- `app/routers/` holds the HTTP endpoints; they call IRSA and then the services.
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

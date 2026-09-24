# Putting the site online

The whole site (website + API) runs as one Docker service on Render's free plan, set up from
`render.yaml` in the repo root. A free uptime monitor keeps it awake.

Checked September 2026 (free plans change, so re-check if something looks different):

- **Render free web service:** $0, sleeps after 15 minutes without visitors and takes about a minute to
  wake, 750 free hours a month (enough for one service running all month), 512 MB RAM, disk wiped on
  restart. Our container peaks around 165 MB of memory.
- **UptimeRobot free plan:** 50 monitors, checks every 5 minutes, allowed for any use.

## One-time setup

### 1. Render

1. Go to https://render.com and choose **Get Started**, then **GitHub** to sign in with your GitHub account.
2. When GitHub asks which repositories Render may access, choose **Only select repositories** and pick
   `planet-x-spherex` (private repos are fine).
3. In the Render dashboard click **New** (top right), then **Blueprint**.
4. Pick `planet-x-spherex`. Render reads `render.yaml` and shows one service, `spherex-star-gazing` (Free).
5. Give the Blueprint a name if asked (anything, e.g. `spherex-star-gazing`) and click **Apply** / **Deploy Blueprint**.
6. The first build takes roughly 5-10 minutes. Open the service to watch the **Logs**; it's done when the
   status turns **Live**.
7. The address is shown at the top of the service page, like `https://spherex-star-gazing.onrender.com`
   (Render adds a suffix if that name is taken).

From then on, every push to `main` redeploys automatically.

### 2. Keep it awake (UptimeRobot)

1. Sign up at https://uptimerobot.com (free plan).
2. **New monitor** → type **HTTP(s)**.
3. URL: your Render address followed by `/api/health`, e.g. `https://spherex-star-gazing.onrender.com/api/health`
4. Interval: **5 minutes**. Save.

The monitor visits every 5 minutes, so the service never reaches the 15-minute sleep timer. It also
emails you if the site goes down.

**Check it's working:** in UptimeRobot the monitor should show **Up** with a green bar of 5-minute
checks. On Render, the service's **Metrics** tab should show it never going idle, and the **Logs**
should show `GET /api/health` every 5 minutes.

### 3. Featured objects warm up by themselves

When the service starts, it fetches the featured objects' image lists and first frames in the
background (`app/services/prewarm.py`), and again every 12 hours. Open `/api/prewarm` on your address
to see progress, e.g. `{"state": "done", "items": {"pluto": "ok (6 frames)", ...}}`. It takes a few
minutes after each deploy (longer if IRSA is slow); until then the first click on a featured object
waits for IRSA as before. Set `PREWARM=0` in Render's environment to turn it off.

## Good to know

- **750 hours:** one always-on service uses about 720-744 hours a month, so keep it to this one free
  service on the Render account.
- **Memory:** a 1 degree field of view makes ~15 MB cutouts. At most two are decoded at once
  (`MAX_PARALLEL_DECODES` in `app/loader.py`) and freed memory is handed back after each, so a burst of
  nine 1 degree colour cutouts peaked at ~390 MB (uncapped it reached ~590 MB, over the 512 MB limit).
- **Cache:** cutouts are cached on disk (max 400 MB, `CACHE_MAX_MB` in `render.yaml`) and the cache is
  wiped when Render restarts the service, so the first view of a spot after a deploy is slower.
- **Updating:** commit and push. Watch the deploy under **Events** in the Render dashboard.
- **Custom domain (optional):** Render service → **Settings** → **Custom Domains**.

## Running the production image yourself

```bash
docker build -t spherex-star-gazing .
docker run -p 10000:10000 spherex-star-gazing
# open http://localhost:10000
```

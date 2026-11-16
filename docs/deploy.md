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

### 4. A database for visitors' flags (Neon, free)

"Flag something that moved" and the Discovery log store flags in Postgres. Render's free server
wipes its disk on every restart, so the database lives at Neon (free plan, no expiry; checked
September 2026).

1. Sign up at https://neon.com and open the console (https://console.neon.tech).
2. **New Project**. Name: `spherex-star-gazing`. Region: pick one in the US (near Render's
   default region, Oregon, `aws-us-west-2`, if offered). Keep the default Postgres version. **Create project**.
3. Click **Connect**. Copy the connection string; it looks like
   `postgresql://neondb_owner:...@ep-something.us-west-2.aws.neon.tech/neondb?sslmode=require`.
4. In Render: the `spherex-star-gazing` service → **Environment** → set `DATABASE_URL` to that string → **Save**.
   (The Blueprint lists `DATABASE_URL` but leaves the value for you to fill in, so it never sits in GitHub.)
5. Also set `ADMIN_TOKEN` to a long random password you choose (for moderation, below). Save; Render redeploys.

The app creates its one table (`flags`) by itself on first use. To check: open the site's
`/api/flags` address; `"permanent": true` means flags are going to Neon.

Neon's free databases pause when idle and wake on the next request, so the first flag after a
quiet spell takes a second longer. That's all.

### 5. Moderating the Discovery log

Open the site with `#admin` at the end of the address (e.g.
`https://spherex-star-gazing.onrender.com/#admin`), go to **Discovery log**, and enter the
`ADMIN_TOKEN` at the bottom. For each flag you can:

- **Approve note**: visitors' names and notes stay hidden until approved (positions, dates and
  the automatic verdict are public straight away).
- **Confirm / Reject**: overrides the automatic status after you've looked at the frames.
- **Hide**: removes a flag from the public log (spam, duplicates).

## Good to know

- Browser caching: files under `assets/` have a content hash in their name and are cached for a year;
  `index.html` is revalidated on every visit so a new deploy shows at once. JavaScript, CSS and JSON
  are gzipped; PNG cutouts are not (already compressed). Cutouts carry `max-age=86400`.
- The social preview image is `frontend/public/og-image.png` (1200×630); the tags that point at it are
  in `frontend/index.html` and use the live address.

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

## Checking performance after a deploy

- `/api/stats`: pictures and arrays held in memory, how many requests were answered from memory
  (`hits`) and how many pictures were actually made (`builds`), downloads in flight, disk cache size.
- The site registers a service worker (`frontend/public/sw.js`) in production. It keeps pictures on
  the visitor's device (up to 600) and image lists for quick return visits. After changing how
  pictures are made, bump `VERSION` in `sw.js` so browsers drop their old copies.
- SPHEREx collections searched: `SIA_COLLECTIONS` (default `spherex_dr1,spherex_qr3`). If IRSA
  renames them again, set this in Render's environment without redeploying code.

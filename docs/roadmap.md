# Roadmap

## Milestone 0: repo skeleton (done)

- [x] Backend: FastAPI app, `/api/frames`, `/api/cutout.png`, disk cache, URL allow-list
- [x] Frontend: React + Vite, Aladin Lite sky map, search (names + coordinates), frame player, time slider
- [x] Tests for the pure logic, CI workflow

## Milestone 1: point search + blink comparator (MVP)

Team decisions (2026-09-22): grouping is switchable, default one frame per planning period;
cutouts 0.25° wide; band 3 selected on first load.

- [x] Run `/api/frames` and `/api/cutout.png` against real IRSA
- [x] Real SIA response as test fixture (`tests/fixtures/sia_spherex_qr2_band2.csv`)
- [x] Frame grouping: `group=period|pass|all`, keeps the best-centered frame in each group; UI toggle
- [x] One brightness scale per sequence (`/api/scale`), so frames don't flicker
- [x] North-up reprojection: SPHEREx's orientation changes between sky passes (~193° at the test
      spot), so every cutout is resampled onto the same north-up, east-left grid. Checked against 2MASS.
- [x] Defaults: 0.25° cutouts, band 3
- [x] Loading and error states; frames IRSA can't cut out (target just off the image) are skipped
- [x] Browser check in headless Chromium: coordinate search, name lookup (M42), map click, grouping toggle
- [x] Detector defects (dead/hot/cold/phantom pixels, missing data) patched using the FLAGS extension.
      Cosmic rays are deliberately left in: their flags are also set on real bright and moving objects,
      and single frames can't separate them from real stars. The UI explains how to tell them apart.
- [x] Retries for IRSA's intermittent "503 Server busy" and a cap on concurrent requests
- [x] Visual design (2026-09-22): dark theme from the team palette (#013025, #01465F, #117D56, #A1CD3F,
      #CCE58F), Inter for text, Cormorant standing in for Astralaga (licence needed for web use; swap-in
      instructions in frontend/src/index.css), site name "SPHEREx Star Gazing". Animations: fade/slide-in,
      hover and press feedback, pulsing object ring, slow drifting starfield; all off with reduced motion.
- [x] Saturated pixels (e.g. the Orion Nebula core) filled instead of showing as black holes

## Milestone 2: track a named object

Team decisions (2026-09-22): view toggles between "follow the object" (default) and "fixed patch of sky";
separate "Spot on the sky" / "Comet or asteroid" modes; featured objects chosen by Claude; ambiguous names
show a pick list.

- [x] `/api/objects/frames` using MOST (`catalog=spherex`): parse the IPAC table, band filter, grouping,
      one-day cache, 404 for unknown names, 409 with `matches` for ambiguous ones (auto-retry when only one
      real candidate, e.g. "Ceres")
- [x] Checked MOST positions against JPL Horizons: within 5 arcsec (< 1 pixel)
- [x] Follow view: each cutout centered on the object's predicted position, ring at the center
- [x] Fixed view: frames where the object stays in one patch of sky, ring placed by projecting its position;
      "moved N pixels in T" readout
- [x] Object path and current position drawn on the sky map
- [x] Per-frame facts: distance from Sun and Earth, light travel time, predicted brightness
- [x] Featured objects, each checked on real frames: 3I/ATLAS (Dec 14 2025, coma and tail visible),
      Pluto (the "Planet X" story), Neptune (found by prediction), Ceres, Eros
- [x] Browser check of every featured object, the pick list, unknown names, and mode switching
- [x] "Center the view here" button in the fixed view, to follow the object to a new patch of sky

## Stretch

- [ ] Band composites (three bands mapped to red, green, blue)
- [ ] All-sky coverage map as a landing view
- [x] Deployment setup: one Docker image (frontend + API) on Render free, `render.yaml` Blueprint,
      UptimeRobot keep-awake; tested locally with a 512 MB limit (peak 165 MB). See docs/deploy.md
- [ ] First live deploy and a check of every feature on the live address

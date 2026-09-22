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
- [ ] Hide single-pixel hits (cosmic rays, bad pixels) using the FLAGS extension; they show up as
      isolated dots that differ from frame to frame and could be mistaken for moving objects
- [ ] Visual design pass (to discuss with the team)

## Milestone 2: track a named object

- [ ] `/api/objects/{name}/frames` using MOST (`catalog=spherex`); parse the "Brief" output
- [ ] Center each cutout on the object's predicted position for that frame
- [ ] Demo with comet 3I/ATLAS

## Stretch

- [ ] Band composites (three bands mapped to red, green, blue)
- [ ] All-sky coverage map as a landing view
- [ ] Deploy (see docs/architecture.md)

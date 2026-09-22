# Roadmap

## Milestone 0: repo skeleton (done)

- [x] Backend: FastAPI app, `/api/frames`, `/api/cutout.png`, disk cache, URL allow-list
- [x] Frontend: React + Vite, Aladin Lite sky map, search (names + coordinates), frame player, time slider
- [x] Tests for the pure logic, CI workflow

## Milestone 1: point search + blink comparator (MVP)

- [x] Run `/api/frames` against real IRSA (column names match; 101 band-2 frames at RA 127.69, Dec -39.18)
- [ ] Replace `tests/fixtures/sia_sample_synthetic.csv` with a real SIA response
- [x] Run `/api/cutout.png` against real IRSA (returns a star-field PNG)
- [ ] Check image orientation (north up?) against the sky map, and whether 0.1° (58 px) is too small
- [ ] Check the Aladin Lite click payload (`e.ra`, `e.dec`) and `gotoObject` callback in the browser
- [ ] One display scale per sequence: add `/api/scale` (or compute from the first frame) and pass
      vmin/vmax to every cutout
- [ ] Group frames sensibly: several frames can share one planning period; decide whether to show all
      or one per period
- [ ] Loading and error states for images that IRSA can't cut out
- [ ] Visual design pass (to discuss with the team)

## Milestone 2: track a named object

- [ ] `/api/objects/{name}/frames` using MOST (`catalog=spherex`); parse the "Brief" output
- [ ] Center each cutout on the object's predicted position for that frame
- [ ] Demo with comet 3I/ATLAS

## Stretch

- [ ] Band composites (three bands mapped to red, green, blue)
- [ ] All-sky coverage map as a landing view
- [ ] Deploy (see docs/architecture.md)

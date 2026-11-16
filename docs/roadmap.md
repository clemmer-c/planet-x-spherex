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

## Milestone 3: colour, and a sky map worth looking at

Team decisions (2026-09-22, after comparing with IRSA's own SPHEREx viewer): background switches to
DSS colored with a survey picker; the map grows and gains an expand button; dragging pans instead of
re-selecting; colour is the default view, from bands 5, 3 and 1.

- [x] Colour images: `/api/color.png` and `/api/color/scale` combine three bands (5, 3, 1 by default)
      into one picture. Lupton-style: each band is levelled against its own background and span, then
      all three are stretched together, so bright stars stay white instead of turning whichever colour
      saturates first. Checked on the Orion Nebula, NGC 253 and a plain star field.
- [x] Band frames are picked per channel by date, preferring images that hold the spot well inside the
      detector; measured on the Orion Nebula, the three bands land within a day or two (worst case 6).
- [x] Missing data handled three ways: a band with no image near this date stands in with its
      neighbour in wavelength, a saturated core is filled from a band that held it, and pixels no band
      photographed stay black
- [x] Each frame's background is measured on the frame itself and only the span is shared, so the
      zodiacal residual drifting between exposures can't shift the colours mid-sequence
- [x] Sky map: DSS colored by default (the same background IRSA uses), with 2MASS, WISE and an all-sky
      panorama in a picker
- [x] Sky map: SPHEREx image outlines from the SIA `s_region` footprints, like IRSA's yellow coverage
      outlines, and a box around the patch of sky the images below cover
- [x] Sky map: about 80% of the window tall, with an expand button (Escape to leave)
- [x] Dragging the map pans it; a click only picks a spot if the pointer barely moved. Before this,
      every pan also moved the selection.

## Validity fixes (from the judge review, 2026-09-24)

- [x] Band labels: SPHEREx's filters change colour across each detector, so a band is a range and each
      spot is seen in one narrow slice. The exact wavelength is now read from each image's WCS-WAVE table
      (`/api/frame-info`) and shown under every frame with a band strip and a "why" explainer; the band
      menu says "one slice of ..."
- [x] Colour caption rewritten (short on screen, full text under "Learn more"): colours compare bands,
      not temperatures. Under each colour frame: each channel's band, date and wavelength, and how many
      hours/days apart the three exposures were (`/api/color/info`)
- [x] Blocky cutouts: scale bar, north/east compass and "1 px = 6.15″" on every frame; sharp/smoothed
      pixel toggle (smoothed labelled display-only); field of view 0.25°, 0.5° or 1° (backend max raised
      to 1°, with a decode cap to stay inside 512 MB)
- [x] Hosting delays: featured objects prewarmed in the background at startup and every 12 h; progress
      bars with elapsed time and typical time for every IRSA wait, with plain messages when it runs long;
      504 with an explanation when MOST times out. UptimeRobot keep-awake check documented in deploy.md
- [x] Sky map console error: survey tiles loaded from fixed CDS addresses instead of letting Aladin try
      IRSA's DSS2 mirror (no CORS header)

## Judge review, section 5, items 1-4 (2026-09-25)

Team decisions: flags stored in Neon Postgres (free); positions public at once, names/notes after
approval; a candidate needs 3 frames on a steady straight path; Mira stays featured and its chart
explains why it can't be measured.

- [x] 1. Make changes jump out: "What changed" view (frame minus the usual sky from other visits;
      orange brighter, blue fainter, per-frame noise model) and "Compare two" swipe between any two frames
- [x] 2. What moved here: known asteroids/comets from SkyBoT labelled on every frame (ring + name when
      likely visible) with a list linking to JPL; leftover spots matched to them, the rest shown as
      "unexplained changes"
- [x] 3. Public contributions: "Flag something that moved" (click the object in several frames or use
      a yellow square), checked on the server (3 frames, straight steady path, moving, not a known
      object via SkyBoT), stored in Postgres, public Discovery log tab, #admin moderation, rate limit,
      honeypot
- [x] 4. Stars and brown dwarfs: featured Barnard's Star (with its 1990s position on the sky map),
      Luhman 16AB (band 5) and Mira; "Brightness over time" chart for any spot or object, points
      coloured by wavelength, saturated frames marked, table view
- [x] Saturated cores of any size filled (Mira's ~16 px core used to show as a black disc)
- [x] `/api/frames` reuses the day-cached six-band image list

## Judge review, section 5, items 5-9 (2026-09-26)

Team decisions: second language Spanish; animation download as both GIF and video; keep the free
hosting (browser caching only, no paid always-on instance or CDN); landing demo auto-plays 3I/ATLAS.

- [x] 5. Spectrum for any spot or object: images chosen across all six bands at a spread of filter
      positions (wavelength predicted from each image's footprint, within 1.5% of the WCS-WAVE value),
      measured with the same photometry, plotted against wavelength with the bands, molecule markers
      (H₂O, CH₄, CO, water ice, CO₂), sky passes coloured separately, log scale, table view, and a
      "what do the dips mean" explainer. "Measure all 102 channels" for the full spectrum. Checked on
      real data: Luhman 16 rising to 4 µm; Ceres (reflected sunlight); 3I/ATLAS with CO₂ gas at 4.24 µm
      (464 mJy against 7 mJy of continuum), plus H₂O at 2.7 µm and CO at 4.7 µm
- [x] 6. Shareable: mode, target, band, grouping, field, frame, view and language kept in the address
      bar and restored on load; "Copy link"; "Download animation" as GIF (gifenc, loaded on demand) or
      video (MediaRecorder: WebM, or MP4 in Safari) with date, scale bar, compass, ring and credit
      drawn on every frame; link-preview image and Open Graph tags
- [x] 7. First impressions: first visit auto-plays 3I/ATLAS with a live thumbnail in a banner (Stop /
      Take the tour); hashed assets cached for a year, index.html revalidated, text gzipped (PNGs not)
- [x] 8. Onboarding and accessibility: 3-step guided tour (spotlight, keyboard ← → and Esc); ← →
      step and space play/pause; screen readers hear the frame, date and motion ("moved 12 pixels
      toward the northeast since the previous frame, 2 minutes earlier") and what "What changed" found;
      flipbook above the map on narrow screens; skip link; English and Spanish for every label and
      explanation (menu, ?lang=es, remembered), with a test that every key is translated
- [x] 9. Submission package: Methods page (sources, every processing step with its file, known limits),
      About page with AI-use disclosure, credits and a not-NASA notice, footer links to both and to the
      GitHub repo, 30-second demo video made from the site (tools/demo-video)
- [x] Sky map opened on a comet from a shared link no longer jumps to M42 (the default was a name,
      looked up asynchronously; now coordinates)

## November 2026 upgrade (five areas)

Team decisions: keep the free hosting and cache harder (no CDN); a 102-channel wavelength slider that
shows the nearest picture per visit with the gap labelled; Inferno as the one extra colour map (grey
stays the default); everything in one update.

- [x] **Data fix:** IRSA retired the QR2 search (Nov 2026), so every spot search returned nothing.
      Now searches Data Release 1 and Quick Release 3 and merges them (one copy per exposure, newest
      processing). MOST frames carry their image corners, so comets work with the wavelength picker.
- [x] 1. Data fidelity: 102-channel picker (`lib/channels.js`, `WavelengthPicker`), readout of the gap
      to the chosen wavelength; Inferno colour map applied in the browser to the lossless greyscale
      PNGs (also in downloads); sub-pixel alignment on the stars (`services/align.py`, < 0.05 px on
      test fields) for fixed-sky sequences, between colour channels, and in "What changed" (stack and
      frames).
- [x] 2. Smooth viewer: frames decoded ahead into a shared cache (`lib/frameCache.js`, memory budget
      by device) and drawn on a canvas (`SkyCanvas`), zoom 1–16× (pinch, Ctrl + scroll, double-click,
      + − 0 keys, buttons) and drag/Shift + arrow pan with a zoom-aware scale bar; timeline grouped
      into six-month sky passes with download progress per frame and Page Up/Down to jump passes;
      slow lookups wait until the frame settles, so scrubbing is instant.
- [x] 3. Comparison: "Compare two" blinks automatically (default) or swipes; B key; motion arrows for
      known asteroids (SkyBoT rates) and the followed object; "Moving through this view" finds known
      asteroids across the sequence by itself and draws their tracks.
- [x] 4. Performance: simultaneous requests for one cutout share one IRSA download, identical picture
      requests share one render, finished PNGs kept in memory with ETags / 304s, arrays cached, frame
      lists cacheable for an hour, service worker on the visitor's device (pictures cache-first, lists
      stale-while-revalidate), sky-map script deferred. Load test (fake IRSA at 0.4 s): 300 simultaneous
      requests for 20 frames in 2.7 s with 20 downloads (10.3 s before sharing renders); repeats < 1 ms.
- [x] 5. Onboarding: first-visit welcome dialog (focus trap, Esc), band legend "What are SPHEREx's
      102 colours?", tooltips on every control, five-step tour, accessible names on the viewer and
      timeline, translated flag hint; axe-core: no violations in English or Spanish.

- [x] **Sky map fix (16 Nov 2026):** CDS (Strasbourg) has been offline since 9 Nov after a
      cybersecurity incident, so the map's script, its background tiles and name lookups all failed
      and the map was blank. Aladin Lite now comes from npm (`aladin-lite@3.8.2`, loaded on demand
      as its own file), backgrounds from NASA/IPAC IRSA's copies of DSS2, 2MASS and AllWISE, and
      names from Sesame mirrors (CfA Harvard, IDIA). The Mellinger "Whole sky" background has no
      mirror and is hidden until CDS is back (see `SkyViewer.jsx`). IRSA collections that fail are
      skipped for 10 minutes (QR3 was answering 502 that day).

## Stretch

- [ ] All-sky coverage map as a landing view
- [x] Deployment setup: one Docker image (frontend + API) on Render free, `render.yaml` Blueprint,
      UptimeRobot keep-awake; tested locally with a 512 MB limit (peak 165 MB). See docs/deploy.md
- [ ] First live deploy and a check of every feature on the live address

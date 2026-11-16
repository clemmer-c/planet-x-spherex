# SPHEREx data: what we use and how

Full research notes are in the project doc "SPHEREx data access research and architecture proposal".

## Images

- Level-2 spectral images, one FITS file per detector per pointing, ~70 MB, 2040 x 2040 pixels, 6.15"/pixel.
- Extensions: IMAGE (MJy/sr), FLAGS, VARIANCE, ZODI, PSF, WCS-WAVE.
- Bands = detectors 1-6: 0.75-1.09, 1.10-1.62, 1.63-2.41, 2.42-3.82, 3.83-4.41, 4.42-5.00 µm.
- Filename: `level2_{period}_{large}_{small}D{detector}_spx_l2b-v{ver}-{date}.fits`,
  e.g. `level2_2025W17_4B_0001_1D2_spx_l2b-v20-2025-240.fits`.
- Planning period (`2025W17_4B`) = about 3.5 days of survey. New data every week. Whole sky every ~6 months.

## Services

| Service | URL | Used for |
|---|---|---|
| SIA v2 | `https://irsa.ipac.caltech.edu/SIA?COLLECTION=spherex_dr1&POS=CIRCLE ra dec r` (and `spherex_qr3`) | find images covering a spot |
| Cutouts | `{image access_url}?center=ra,dec&size=deg` | small FITS around a spot |
| MOST | `https://irsa.ipac.caltech.edu/cgi-bin/MOST/nph-most?catalog=spherex&input_type=name_input&obj_name=...` | images of a comet/asteroid (milestone 2) |
| TAP | `https://irsa.ipac.caltech.edu/TAP` | newest week (SIA lags ~1 day), complex queries |
| AWS S3 | `s3://nasa-irsa-spherex` (us-east-1, no credentials) | bulk / server-side work |

Collections (IRSA's SPHEREx Archive User Guide, "SPHEREx Data Access", 12 Nov 2026): `spherex_dr1`
(Data Release 1, wide survey), `spherex_dr1_deep`, `spherex_dr1_cube` (all-sky cube), `spherex_qr3`
(Quick Release 3, wide), `spherex_qr3_deep`. "DR1 and QR3 together supersede QR2": QR2 is no longer
searchable, though its files stay downloadable until February 2027. The site searches `spherex_dr1`
and `spherex_qr3` (setting `SIA_COLLECTIONS`) and merges them, keeping one copy of each exposure
(the newest processing; `services/sia.merge_releases`). Image paths: `ibe/data/spherex/{dr1,qr3}/level2/...`.

**November 2026:** before this change the site still searched `spherex_qr2`, which IRSA had retired,
so every "Spot on the sky" search came back empty while comet searches (MOST, already on DR1) worked.

MOST rows include the four image corners (`ra1..dec4`); since November 2026 these are passed on as
each frame's `footprint`, in the same order as SIA's `s_region` (checked: the wavelength estimated
from them matched the images' own wavelength tables to within 1.5% for 3I/ATLAS in bands 1, 3, 4).

## Things to watch

- Zodiacal light is included in IMAGE; subtract ZODI before comparing epochs (we do by default).
- Linear variable filters: wavelength changes across the detector, so the same star can be measured
  at slightly different wavelengths in different frames. Brightness changes aren't always real.
  The exact wavelength for any pixel is in each file: the IMAGE header has an alternate WCS "W"
  (`CTYPE1W = 'WAVE-TAB'`, `PS1_0W = 'WCS-WAVE'`) pointing at the WCS-WAVE table, a 9x9 grid of
  (wavelength, bandwidth) over the detector (`X`, `Y` at detector pixels 1...2040). astropy reads it with
  `WCS(header, fobj=hdul, key="W")`. Cutouts keep the table and shift `CRPIX1W/2W` so cutout pixels map
  to detector pixels. Checked September 2026 on a band-1 cutout of M42: 0.908 um, 0.023 um wide, and
  the same spot's bands 5/3/1 in a colour frame at 4.03, 1.68 and 0.975 um. `/api/frame-info` and
  `/api/color/info` report this, and the site shows it under every frame.
- Use one display scale (vmin/vmax) for a whole blink sequence.
- Orientation changes between sky passes; reproject every cutout north up before comparing.
- A spot is seen in bursts, one per ~6-month pass. Test spot (RA 127.69, Dec -39.18), band 2:
  101 images, 12 planning periods, 3 passes (Apr-May 2025, Nov-Dec 2025, May 2026).
- SIA's BAND filter matches any wavelength overlap, so neighbouring detectors come back too;
  we filter by the detector number in the filename.
- Each row carries `s_region`, the image's outline as "POLYGON ICRS ra1 dec1 ...". We draw these on the
  sky map, the way IRSA's own viewer shows its coverage.
- A detector is 2040 px at 6.15", about 3.49 degrees across, so `s_ra`/`s_dec` (the image center) tells
  you how close to an edge a spot falls. Past about 1.4 degrees a 0.25 degree cutout starts running off
  the detector, which matters for colour images: one band stopping short leaves a seam.

## Colour from three bands

- Asking SIA without a BAND filter returns every band for a spot in one query, so a colour image needs
  one search, not three. We cache that answer for a day.
- The six detectors see a given spot at different times. Measured on the Orion Nebula (39 band-3 images):
  the nearest band-1 image is a median 2.2 days away, the nearest band-5 image 1.1 days; worst case 5.7
  days. Nothing moves in that time except solar-system objects, so a colour image of one patch of sky is
  honest, and a comet or asteroid shows up in one colour only.
- Default mapping: band 5 (3.83-4.41 um) red, band 3 (1.63-2.41 um) green, band 1 (0.75-1.09 um) blue.
- Raw brightness differs by more than 10x between bands at the same spot, so each band has to be levelled
  against its own background and span before the three are combined.

## Moving objects (MOST)

- `https://irsa.ipac.caltech.edu/cgi-bin/MOST/nph-most?catalog=spherex&input_type=name_input&obj_name=...&output_mode=Brief`
  (or `input_type=naifid_input&obj_naifid=...`). Returns an IPAC table: one row per image and detector, with
  `ra_obj`/`dec_obj` (predicted position), `dist_ctr` (degrees from image center), `sun_dist`, `geo_dist`,
  `phase`, `vmag` (99 = unknown, e.g. planets), `uri` (image path under irsa.ipac.caltech.edu).
- Errors come back as HTTP 400 text ("Object Name Error"), listing matches for ambiguous names.
- Positions agree with JPL Horizons to under 5 arcsec. Queries take 5-25 s.
- Example coverage (band 3): 3I/ATLAS 59 images (Aug 2025, Dec 2025, Mar 2026); Ceres 38; Pluto 32;
  Neptune 52; Eros 113. Comet Lemmon (C/2025 A6) is covered but too faint by then to see.

## Flags

FLAGS bit numbers are in the FLAGS header (`MP_*` keywords): 0 transient, 1 overflow, 2 SUR error, 4 phantom,
6 nonfunctional, 9 missing data, 10 hot, 11 cold, 17 persistence, 19 outlier, 21 known source.
Bits 0, 1, 2 and 19 are also set on real bright or moving objects (checked on Ceres, Pluto, 3I/ATLAS), so only
4, 6, 9, 10, 11 are safe to mask. 61% of isolated single-pixel spikes carry no flag at all.

## IRSA reliability

The cutout service sometimes answers "503 Server busy, retry later", more often under parallel requests.
Retrying after a second or two works.

MOST can stop answering altogether for a while: on 2026-09-24 every MOST request (from our dev machine
and from the live site) timed out after 3 minutes for over an hour, while SIA and cutouts worked. The
API now answers 504 with a plain explanation, the site shows a progress bar that says when a search is
running long, and the featured objects are fetched in the background at startup and every 12 hours
(retrying every 15 minutes after a failure), so they stay available from the cache through an outage.

## Known asteroids and comets (SkyBoT)

`/api/known` asks IMCCE's SkyBoT cone search (https://ssp.imcce.fr/webservices/skybot/) which known
solar-system bodies were in a picture at the middle of its exposure: JSON, one row per object with
position, class, V magnitude, motion and position error; HTTP 204 when nothing is there. Checked
September 2026: Ceres came back 0.3 arcsec from MOST's position for the same SPHEREx frame.

- Positions are geocentric (`-loc=500`); SPHEREx's 700 km orbit shifts nearby objects slightly, so
  matches allow 3 px of slack.
- SkyBoT sometimes answers 204 ("nothing here") for a field that does hold objects, e.g. when several
  frames are asked at once. Empty answers are asked twice and remembered for an hour only.
- Detection limit, tested on two ecliptic fields (band 1): asteroids of V 14 and 16 showed up clearly in
  difference images; V 18-19.5 did not. So V <= 17 is labelled "likely visible" and only V <= 19 is
  used to explain leftover spots.

## Brightness (photometry)

`/api/photometry` sums the light within 2.5 px of the target, minus the sky level in a 5-9 px ring
(sigma-clipped), with error bars from the VARIANCE extension; edge pixels count by their share of
area. No aperture correction (a few percent in the PSF's far wings is left out the same way every
time). Stars brighter than roughly 150 mJy in band 2 overflow the detector (FLAGS bit OVERFLOW) and
are reported as "too bright to measure" rather than as a number that is too low: Mira overflows in
every band, Barnard's Star partly. Every frame sees the target at a slightly different wavelength,
so the light curve colours each point by wavelength: a Mira-type star measured 47 mJy at 1.11 um and
86 mJy at 1.63 um within days of each other.

## What changed (difference images)

`/api/reference` stacks up to 25 frames of the spot (one per planning period, spread over every sky
pass, 15 for 1 degree fields), each scaled to a first-guess median. For each frame, `/api/diff.png`
and `/api/changes` subtract the median of the frames from *other visits* (more than 10 days away),
so an object crossing during this visit leaves no trace in the reference. Each frame is matched to
the reference with a robust gain + offset fit first. The expected noise includes a share of each
star's brightness (typically 5-15%), measured per frame, because SPHEREx's large pixels and
changing wavelength leave small leftovers on every star. Tested on Ceres (a clean orange spot, stars
gone) and two ecliptic fields; single-frame "unexplained" spots at 7 sigma are mostly cosmic rays.

## Spectrum (per-image wavelengths)

SPHEREx's linear variable filters change wavelength along one axis of each detector, so where a target
falls on the detector sets the wavelength it's seen at. The SIA `s_region` footprint's corners are in
detector order: along the edge from the first to the fourth corner the wavelength falls from `em_max` to
`em_min`, close to evenly in log(wavelength) (constant resolving power). Checked 2026-09-26 on 42 band-3
images of Barnard's Star and samples in bands 1 and 5: the prediction is within 1.5% of the WCS-WAVE
value, good enough to choose images at a spread of wavelengths without downloading them. The chart then
uses the exact WCS-WAVE value of each measured image (`frontend/src/lib/spectrum.js`).

A quick look measures 37 images (6, 6, 6, 9, 5, 5 per band; band 4 is widest); "all 102 channels" up to
17 per band. Each is a 0.05° cutout (29 px) measured with the same aperture photometry as the light
curve; about 1 s per image once IRSA is warm, three at a time. For a moving object only the visit
nearest the frame on screen is used (frames with no gap longer than 30 days), since its distance, and so
its brightness, changes between visits.

Real results: 3I/ATLAS, 8-14 Dec 2025, shows CO₂ gas at 4.24-4.28 µm (464 and 309 mJy against about
7 mJy of continuum), and smaller bumps from H₂O at 2.7 µm and CO at 4.7 µm, matching the SPHEREx team's
report (Lisse et al. 2025, RNAAS 9, 242). Ceres saturates in most images at this date.

## Credit (required)

"This publication makes use of data products from the Spectro-Photometer for the History of the Universe,
Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory
and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration."
DOIs: QR2 10.26131/IRSA652, QR3 10.26131/IRSA662.

## Sky map and name lookup (November 2026)

CDS (Strasbourg) has been degraded since 9 November 2026 by a cybersecurity incident; its notice at
https://cds.unistra.fr lists mirrors. The site now uses:

- Aladin Lite from npm (`aladin-lite`, GPL-3, https://github.com/cds-astro/aladin-lite), served by
  our own site instead of `aladin.cds.unistra.fr`.
- Background tiles (HiPS) from IRSA: `https://irsa.ipac.caltech.edu/data/hips/CDS/DSS2/color/`,
  `.../CDS/2MASS/Color/`, `.../CDS/AllWISE/RGB-W4-W2-W1/` (all send `Access-Control-Allow-Origin: *`).
  Other mirrors CDS lists: ESA `skies.esac.esa.int`, MAST on AWS, CSIRO CASDA, China-VO.
- Names: Sesame at `https://vizier.cfa.harvard.edu/viz-bin/nph-sesame/-oI/A?NAME`, then IDIA, then
  CDS (`frontend/src/lib/resolveName.js`).

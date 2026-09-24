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
| SIA v2 | `https://irsa.ipac.caltech.edu/SIA?COLLECTION=spherex_qr2&POS=CIRCLE ra dec r` | find images covering a spot |
| Cutouts | `{image access_url}?center=ra,dec&size=deg` | small FITS around a spot |
| MOST | `https://irsa.ipac.caltech.edu/cgi-bin/MOST/nph-most?catalog=spherex&input_type=name_input&obj_name=...` | images of a comet/asteroid (milestone 2) |
| TAP | `https://irsa.ipac.caltech.edu/TAP` | newest week (SIA lags ~1 day), complex queries |
| AWS S3 | `s3://nasa-irsa-spherex` (us-east-1, no credentials) | bulk / server-side work |

Collections: `spherex_qr2` (wide survey), `spherex_qr2_deep` (deep fields), `spherex_qr2_cal` (calibration).
QR3 started September 2026; check whether it has its own collection name before switching.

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

## Credit (required)

"This publication makes use of data products from the Spectro-Photometer for the History of the Universe,
Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory
and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration."
DOIs: QR2 10.26131/IRSA652, QR3 10.26131/IRSA662.

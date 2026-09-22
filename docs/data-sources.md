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
- Use one display scale (vmin/vmax) for a whole blink sequence.
- Orientation changes between sky passes; reproject every cutout north up before comparing.
- A spot is seen in bursts, one per ~6-month pass. Test spot (RA 127.69, Dec -39.18), band 2:
  101 images, 12 planning periods, 3 passes (Apr-May 2025, Nov-Dec 2025, May 2026).
- SIA's BAND filter matches any wavelength overlap, so neighbouring detectors come back too;
  we filter by the detector number in the filename.

## Credit (required)

"This publication makes use of data products from the Spectro-Photometer for the History of the Universe,
Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory
and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration."
DOIs: QR2 10.26131/IRSA652, QR3 10.26131/IRSA662.

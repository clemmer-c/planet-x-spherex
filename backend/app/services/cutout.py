"""Build IRSA cutout URLs for SPHEREx images.

IRSA returns a small FITS file when you add ?center=RA,DEC&size=DEG to an image URL
(https://irsa.ipac.caltech.edu/ibe/cutouts.html). That avoids downloading the full ~70 MB file.

Our API takes an image URL from the browser, so we only allow SPHEREx files on IRSA.
Otherwise anyone could make our server fetch arbitrary URLs.
"""

from urllib.parse import urlencode, urlsplit, urlunsplit

ALLOWED_HOST = "irsa.ipac.caltech.edu"
ALLOWED_PATH_PREFIX = "/ibe/data/spherex/"


class CutoutError(ValueError):
    pass


def validate_image_url(url: str) -> str:
    """Return the URL without query or fragment, or raise CutoutError if it is not a SPHEREx FITS file."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname != ALLOWED_HOST or parts.port not in (None, 443):
        raise CutoutError("only https://irsa.ipac.caltech.edu SPHEREx images are allowed")
    if not parts.path.startswith(ALLOWED_PATH_PREFIX) or ".." in parts.path:
        raise CutoutError("only SPHEREx image paths are allowed")
    if not parts.path.endswith(".fits"):
        raise CutoutError("image URL must point at a .fits file")
    return urlunsplit(("https", ALLOWED_HOST, parts.path, "", ""))


def build_cutout_url(image_url: str, ra: float, dec: float, size_deg: float, max_size_deg: float) -> str:
    base = validate_image_url(image_url)
    if not 0 <= ra < 360 or not -90 <= dec <= 90:
        raise CutoutError("ra/dec out of range")
    if not 0 < size_deg <= max_size_deg:
        raise CutoutError(f"size must be in (0, {max_size_deg}] degrees")
    return f"{base}?{urlencode({'center': f'{ra},{dec}', 'size': size_deg})}"

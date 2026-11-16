"""Response shapes the frontend can rely on."""

from pydantic import BaseModel


class Frame(BaseModel):
    """One SPHEREx spectral image (one detector, one pointing) that covers the searched spot."""

    obs_id: str
    access_url: str
    planning_period: str | None = None  # e.g. "2025W18_2B", about 3.5 days of survey
    detector: int | None = None  # 1-6, same as SPHEREx band number
    time_start: str | None = None  # ISO 8601, UTC
    time_end: str | None = None
    mjd_start: float | None = None
    wavelength_min_um: float | None = None
    wavelength_max_um: float | None = None
    center_ra: float | None = None  # center of the full image, degrees
    center_dec: float | None = None
    footprint: list[list[float]] | None = None  # image outline, [[ra, dec], ...], drawn on the sky map
    group_size: int = 1  # how many frames this one stands for after grouping

    # Only for moving objects (from MOST): where the object was in this image, and its circumstances.
    object_ra: float | None = None
    object_dec: float | None = None
    offset_deg: float | None = None  # object's distance from the image center
    sun_distance_au: float | None = None
    earth_distance_au: float | None = None
    phase_angle_deg: float | None = None  # Sun-object-Earth angle
    predicted_vmag: float | None = None  # predicted visible-light brightness (lower = brighter)


class FrameList(BaseModel):
    ra: float
    dec: float
    radius_deg: float
    band: int | None
    group: str  # "period", "pass" or "all"
    total_frames: int  # before grouping
    count: int  # after grouping
    frames: list[Frame]  # sorted oldest first


class ObjectInfo(BaseModel):
    name: str | None  # as JPL Horizons names it, e.g. "1 Ceres (A801 AA)"
    query: str  # what was searched for
    naif_id: int | None = None


class ObjectTrack(BaseModel):
    object: ObjectInfo
    band: int | None
    group: str
    total_frames: int  # in this band, before grouping
    count: int
    frames: list[Frame]  # oldest first; each has object_ra/object_dec


class ObjectMatch(BaseModel):
    name: str
    type: str
    naif_id: int
    designation: str | None = None


class Scale(BaseModel):
    """Display limits in MJy/sr, shared by every frame in a sequence so brightness doesn't flicker."""

    vmin: float
    vmax: float


class Alignment(BaseModel):
    """How one frame was lined up with its sequence's reference frame (services/align.py).

    dx/dy: offset measured from the stars, in SPHEREx pixels (east-west, north-south as drawn).
    applied: whether the picture was resampled to remove it (small or untrustworthy offsets aren't).
    """

    dx_px: float = 0.0
    dy_px: float = 0.0
    arcsec: float = 0.0
    quality: float = 0.0
    ok: bool = False
    applied: bool = False
    reference: bool = False  # this is the reference frame itself


class ChannelScale(Scale):
    """Display limits for one colour channel of a three-band image."""

    band: int  # SPHEREx band 1-6
    time_start: str | None = None  # when this band's image was taken
    available: bool = True  # False when no image of this band is close enough in time


class ColorScale(BaseModel):
    channels: list[ChannelScale]  # red, green, blue


class FrameInfo(BaseModel):
    """What one image actually measured at the spot being viewed.

    SPHEREx's filters change colour across each detector, so a band (e.g. band 1, 0.75-1.09 um)
    is a range, and the spot being viewed was seen in just one narrow slice of it.
    """

    wavelength_um: float | None = None  # centre of the slice this spot was seen in
    bandwidth_um: float | None = None  # width of that slice


class ChannelInfo(FrameInfo):
    """One colour channel of a three-band image: which band, when, and at what wavelength."""

    band: int
    time_start: str | None = None
    available: bool = True  # False when that band has no image of the spot close enough in time


class ColorInfo(BaseModel):
    channels: list[ChannelInfo]  # red, green, blue
    span_hours: float | None = None  # time between the earliest and latest of the three images


class Photometry(FrameInfo):
    """How bright the target is in one image (services/photometry.py)."""

    status: str  # "ok", "saturated" (too bright to measure) or "off_image"
    flux_mjy: float | None = None  # flux density, millijanskys
    err_mjy: float | None = None
    ab_mag: float | None = None  # the same brightness as an AB magnitude


class KnownObject(BaseModel):
    """A known solar-system body inside a picture (services/known.py)."""

    name: str  # e.g. "(1) Ceres"
    number: int | None = None
    kind: str  # e.g. "Main-belt asteroid", "Comet"
    ra: float
    dec: float
    x: float  # position in the picture, fraction of its width from the left
    y: float  # ... and of its height from the top
    vmag: float | None = None  # predicted visible brightness
    likely_visible: bool = False  # bright enough that SPHEREx probably shows it (rough guide)
    rate_arcsec_per_hour: float | None = None
    rate_ra_arcsec_per_hour: float | None = None  # east positive, on the sky
    rate_dec_arcsec_per_hour: float | None = None  # north positive
    distance_au: float | None = None
    position_error_arcsec: float | None = None
    link: str


class KnownObjects(BaseModel):
    objects: list[KnownObject]
    source: str


class Reference(BaseModel):
    """The frames the "usual sky" of a spot is made from, used by /api/diff.png and /api/changes."""

    ref_id: str
    frames_used: int
    passes: int  # roughly how many separate visits (~6 months apart) they span


class ChangeSpot(BaseModel):
    """A spot brighter than usual in one frame's difference image."""

    x: float  # fraction of the picture width from the left
    y: float  # fraction of the height from the top
    ra: float
    dec: float
    snr: float  # how many times stronger than the noise
    on_star: bool  # sits on a bright star: probably that star not cancelling perfectly
    sharp: bool  # nearly all in one pixel, like a cosmic-ray hit
    match: str | None = None  # the known object it matches, if any
    unexplained: bool  # not a known object and not on a star: worth a closer look


class ChangeReport(BaseModel):
    residuals: list[ChangeSpot]
    known: list[KnownObject]
    known_error: str | None = None  # set if SkyBoT couldn't be reached
    reference_kind: str  # "other visits", "same visit" or "all" (services/difference.reference_for)

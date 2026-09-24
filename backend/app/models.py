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

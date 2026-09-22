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
    group_size: int = 1  # how many frames this one stands for after grouping


class FrameList(BaseModel):
    ra: float
    dec: float
    radius_deg: float
    band: int | None
    group: str  # "period", "pass" or "all"
    total_frames: int  # before grouping
    count: int  # after grouping
    frames: list[Frame]  # sorted oldest first


class Scale(BaseModel):
    """Display limits in MJy/sr, shared by every frame in a sequence so brightness doesn't flicker."""

    vmin: float
    vmax: float

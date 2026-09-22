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


class FrameList(BaseModel):
    ra: float
    dec: float
    radius_deg: float
    band: int | None
    count: int
    frames: list[Frame]  # sorted oldest first

"""Settings, read once from environment variables. Every value has a working default."""

import os
from dataclasses import dataclass, field


def _list(name: str, default: str) -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    irsa_base: str = os.getenv("IRSA_BASE", "https://irsa.ipac.caltech.edu")
    # SIA collections searched for a spot's images, merged (an exposure in more than one keeps its
    # latest processing). IRSA retired the QR2 search in November 2026: Data Release 1 (DR1) holds
    # the reprocessed first year and Quick Release 3 (QR3) the weekly data since (IRSA's SPHEREx
    # Archive User Guide, "SPHEREx Data Access", 12 Nov 2026). SIA_COLLECTION (one name) still works.
    sia_collections: list[str] = field(
        default_factory=lambda: _list("SIA_COLLECTIONS", os.getenv("SIA_COLLECTION", "spherex_dr1,spherex_qr3"))
    )
    sia_max_records: int = int(os.getenv("SIA_MAX_RECORDS", "2000"))
    # A colour image needs the image list for all six bands; reuse it for a day (new data is weekly).
    sia_cache_s: float = float(os.getenv("SIA_CACHE_S", "86400"))
    # How far in time another band's image may be and still join a colour composite.
    color_max_gap_days: float = float(os.getenv("COLOR_MAX_GAP_DAYS", "7"))
    default_cutout_size_deg: float = float(os.getenv("DEFAULT_CUTOUT_SIZE_DEG", "0.25"))
    # The site offers 0.25, 0.5 and 1 degree fields. 1 degree is ~585 px, and IRSA's cutout of it
    # (fetched 1.45x wider so it can be rotated north up) is ~15 MB before we slim it.
    max_cutout_size_deg: float = float(os.getenv("MAX_CUTOUT_SIZE_DEG", "1.0"))
    cache_dir: str = os.getenv("CACHE_DIR", ".cache")
    cache_max_mb: int = int(os.getenv("CACHE_MAX_MB", "500"))
    # Built frontend to serve at "/" (the Docker image puts it here). Ignored if the folder is missing.
    static_dir: str = os.getenv("STATIC_DIR", "../frontend/dist")
    http_timeout_s: float = float(os.getenv("HTTP_TIMEOUT_S", "60"))
    # MOST works out an orbit and checks every SPHEREx exposure: 5-25 s is normal.
    most_timeout_s: float = float(os.getenv("MOST_TIMEOUT_S", "180"))
    # New SPHEREx data arrives weekly, so a day-old list of an object's images is fine to reuse.
    most_cache_s: float = float(os.getenv("MOST_CACHE_S", "86400"))
    # Fetch the featured objects' image lists (and a starter spot) in the background when the
    # server starts, and again every few hours, so a visitor's first click is answered from the
    # cache instead of waiting up to a minute for IRSA. Set PREWARM=0 to turn off (tests do).
    prewarm: bool = os.getenv("PREWARM", "1") not in ("0", "false", "False", "")
    prewarm_interval_s: float = float(os.getenv("PREWARM_INTERVAL_S", str(12 * 3600)))
    # Visitors' flags (routers/flags.py). DATABASE_URL: a Postgres connection string (e.g. a free
    # Neon database, see docs/deploy.md). Without it, flags go to a local SQLite file, which is
    # fine for development but wiped on every deploy on Render's free plan.
    database_url: str | None = os.getenv("DATABASE_URL") or None
    flags_sqlite_path: str = os.getenv("FLAGS_SQLITE_PATH", ".data/flags.sqlite3")
    # Secret for approving notes and marking flags confirmed/rejected. Moderation is off if unset.
    admin_token: str | None = os.getenv("ADMIN_TOKEN") or None
    # Mixed into the hash of visitors' IP addresses (used only to limit flags per hour; the address
    # itself is never stored).
    flag_salt: str = os.getenv("FLAG_SALT", "spherex-star-gazing")
    flags_per_hour: int = int(os.getenv("FLAGS_PER_HOUR", "12"))
    skybot_timeout_s: float = float(os.getenv("SKYBOT_TIMEOUT_S", "40"))
    cors_origins: list[str] = field(default_factory=lambda: _list("CORS_ORIGINS", "http://localhost:5173"))

    @property
    def sia_endpoint(self) -> str:
        return f"{self.irsa_base}/SIA"

    @property
    def most_endpoint(self) -> str:
        return f"{self.irsa_base}/cgi-bin/MOST/nph-most"


settings = Settings()

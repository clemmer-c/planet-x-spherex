"""Settings, read once from environment variables. Every value has a working default."""

import os
from dataclasses import dataclass, field


def _list(name: str, default: str) -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    irsa_base: str = os.getenv("IRSA_BASE", "https://irsa.ipac.caltech.edu")
    sia_collection: str = os.getenv("SIA_COLLECTION", "spherex_qr2")
    sia_max_records: int = int(os.getenv("SIA_MAX_RECORDS", "2000"))
    default_cutout_size_deg: float = float(os.getenv("DEFAULT_CUTOUT_SIZE_DEG", "0.25"))
    max_cutout_size_deg: float = float(os.getenv("MAX_CUTOUT_SIZE_DEG", "0.5"))
    cache_dir: str = os.getenv("CACHE_DIR", ".cache")
    http_timeout_s: float = float(os.getenv("HTTP_TIMEOUT_S", "60"))
    cors_origins: list[str] = field(default_factory=lambda: _list("CORS_ORIGINS", "http://localhost:5173"))

    @property
    def sia_endpoint(self) -> str:
        return f"{self.irsa_base}/SIA"

    @property
    def most_endpoint(self) -> str:
        return f"{self.irsa_base}/cgi-bin/MOST/nph-most"


settings = Settings()

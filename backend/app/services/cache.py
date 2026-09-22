"""A small on-disk cache, keyed by URL.

Cutouts never change once published, so they never expire. Search results (like MOST's list of
images for an object) grow as new data arrives each week, so callers can pass max_age_s.
"""

import hashlib
import time
from pathlib import Path


class DiskCache:
    def __init__(self, directory: str | Path):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        return self.directory / hashlib.sha256(key.encode()).hexdigest()

    def get(self, key: str, max_age_s: float | None = None) -> bytes | None:
        path = self._path(key)
        try:
            if max_age_s is not None and time.time() - path.stat().st_mtime > max_age_s:
                return None
            return path.read_bytes()
        except FileNotFoundError:
            return None

    def set(self, key: str, value: bytes) -> None:
        path = self._path(key)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(value)
        tmp.replace(path)  # atomic, so readers never see half a file

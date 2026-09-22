"""A small on-disk cache, keyed by URL, with a size cap.

Cutouts never change once published, so they never expire. Search results (like MOST's list of
images for an object) grow as new data arrives each week, so callers can pass max_age_s.

The site runs on one always-on server, so the cache is capped (max_bytes). When it grows past
the cap, the least recently used entries are deleted until it is back under 90% of the cap.
"""

import hashlib
import os
import time
from pathlib import Path


class DiskCache:
    def __init__(self, directory: str | Path, max_bytes: int | None = None):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.max_bytes = max_bytes
        self._size = self._scan_size()

    def _path(self, key: str) -> Path:
        return self.directory / hashlib.sha256(key.encode()).hexdigest()

    def _scan_size(self) -> int:
        return sum(p.stat().st_size for p in self.directory.iterdir() if p.is_file())

    @property
    def size_bytes(self) -> int:
        return self._size

    def get(self, key: str, max_age_s: float | None = None) -> bytes | None:
        path = self._path(key)
        try:
            stat = path.stat()
            if max_age_s is not None and time.time() - stat.st_mtime > max_age_s:
                return None
            data = path.read_bytes()
        except FileNotFoundError:
            return None
        if max_age_s is None:
            # Mark as recently used for eviction (only for entries that don't expire by age,
            # since touching mtime would reset their age).
            try:
                os.utime(path)
            except OSError:
                pass
        return data

    def set(self, key: str, value: bytes) -> None:
        path = self._path(key)
        old = path.stat().st_size if path.exists() else 0
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(value)
        tmp.replace(path)  # atomic, so readers never see half a file
        self._size += len(value) - old
        if self.max_bytes is not None and self._size > self.max_bytes:
            self._evict()

    def _evict(self) -> None:
        entries = []
        for p in self.directory.iterdir():
            if p.is_file() and p.suffix != ".tmp":
                st = p.stat()
                entries.append((st.st_mtime, st.st_size, p))
        entries.sort()  # oldest first
        size = sum(e[1] for e in entries)
        target = int(self.max_bytes * 0.9)
        for _mtime, nbytes, p in entries:
            if size <= target:
                break
            try:
                p.unlink()
                size -= nbytes
            except FileNotFoundError:
                pass
        self._size = size

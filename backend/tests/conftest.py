"""Shared test setup. Runs before any test module imports the app."""

import os

# No background calls to IRSA during tests (see app/services/prewarm.py).
os.environ.setdefault("PREWARM", "0")

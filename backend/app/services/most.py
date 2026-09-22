"""Moving Object Search Tool (MOST): find SPHEREx images of a named comet or asteroid.

MOST API docs: https://irsa.ipac.caltech.edu/applications/MOST/MOSTProgramInterface.html
MOST works out where the object was at each SPHEREx observation time and returns the
images that covered it. This is milestone 2; parsing the response is still to do.
"""

from urllib.parse import urlencode


def build_most_url(endpoint: str, name: str, obs_begin: str | None = None, obs_end: str | None = None) -> str:
    """URL for a MOST name search. Dates are 'YYYY-MM-DD' (UT)."""
    name = name.strip()
    if not name or len(name) > 100:
        raise ValueError("object name must be 1-100 characters")
    params = {
        "catalog": "spherex",
        "input_type": "name_input",
        "obj_name": name,
        "output_mode": "Brief",
    }
    if obs_begin:
        params["obs_begin"] = obs_begin.replace("-", " ")
    if obs_end:
        params["obs_end"] = obs_end.replace("-", " ")
    return f"{endpoint}?{urlencode(params)}"


def parse_most_response(text: str) -> list[dict]:
    # TODO(milestone 2): run a real query, check the "Brief" output format, then parse it
    # into the same frame shape as services/sia.py plus the object's predicted RA/Dec per frame.
    raise NotImplementedError("MOST response parsing is planned for milestone 2")

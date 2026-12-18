"""Shared outline of Via Vittorio Emanuele, used by the street hero and by the two squares it joins.
The paving ends on the line between the corners of the houses at each end (OSM footprints), so it never
sticks out into the squares; the squares are cut by exactly this outline."""
from shapely.geometry import LineString, Polygon

VIA_LINE = [(3399.0, -631.4), (3328.0, -646.9)]
VIA_WIDTH = 9.2
# house corners at the ends of the street: (north, south) at the statue end, then at Piazza della Repubblica
EAST = ((3393.01, -637.37), (3392.55, -628.12))
WEST = ((3330.6, -650.8), (3329.56, -641.99))


def _extend(a, b, d):
    dx, dz = b[0] - a[0], b[1] - a[1]
    n = (dx * dx + dz * dz) ** 0.5
    return (a[0] - dx / n * d, a[1] - dz / n * d), (b[0] + dx / n * d, b[1] + dz / n * d)


def via_clip() -> Polygon:
    """Area between the two end lines (extended 2 m past the corners, under the walls)."""
    e0, e1 = _extend(*EAST, 2.0)
    w0, w1 = _extend(*WEST, 2.0)
    return Polygon([e0, e1, w1, w0])


def via_area(margin: float = 1.0) -> Polygon:
    """The street's paved area: buffer of the axis, cut at the house corners."""
    return LineString(VIA_LINE).buffer(VIA_WIDTH / 2 + margin, cap_style=2).intersection(via_clip())


# ---------------------------------------------------------------- lungomare north of the ferry pier
# palm planters measured on the 2022 orthophoto (8 px/m), every ~12 m; smoothed with a quadratic x(z)
_PALMS_RAW = [(3455.6, -668.1), (3460.6, -680.0), (3465.6, -690.6), (3471.3, -702.5), (3475.3, -713.1), (3480.6, -724.4),
              (3486.5, -736.3), (3491.3, -747.5), (3496.0, -757.5), (3501.3, -770.0), (3505.6, -780.6), (3511.3, -791.9),
              (3515.6, -802.5), (3520.6, -813.8), (3525.6, -824.4), (3530.6, -835.6), (3535.6, -846.9), (3541.3, -857.8),
              (3545.6, -868.8)]


def _fit():
    import numpy as np
    z = np.array([p[1] for p in _PALMS_RAW]); x = np.array([p[0] for p in _PALMS_RAW])
    return np.polyfit(z, x, 2)


_C = _fit()
PALM_X = lambda z: float(_C[0] * z * z + _C[1] * z + _C[2])          # noqa: E731
PALMS = [(round(PALM_X(z), 2), z) for _, z in _PALMS_RAW]
Z_SOUTH, Z_NORTH = -649.3, -878.0
KERB_OFF = 8.6          # palm row to the road kerb (railing), metres: the step in the LiDAR DTM


def lm_frame(z):
    """point on the palm row at z, unit tangent (northwards) and unit normal towards the sea"""
    import math
    x = PALM_X(z)
    dx = 2 * _C[0] * z + _C[1]        # dx/dz
    t = (-dx, -1.0)                   # going north: z decreases
    n_ = math.hypot(*t); t = (t[0] / n_, t[1] / n_)
    n = (-t[1], t[0])                 # rotate so it points east (sea)
    if n[0] < 0:
        n = (-n[0], -n[1])
    return (x, z), t, n


def lm_point(z, v):
    """point at offset v (m) from the palm row towards the sea (negative: towards the road)"""
    (x, zz), _, n = lm_frame(z)
    return (x + n[0] * v, zz + n[1] * v)


def lm_line(v, z0=Z_SOUTH, z1=Z_NORTH, step=4.0):
    pts, z = [], z0
    while z > z1:
        pts.append(lm_point(z, v)); z -= step
    pts.append(lm_point(z1, v))
    return pts


def lungomare_area(width=32.0):
    """promenade between the kerb and `width` m towards the sea (build_hero clips it to land and quays)"""
    from shapely.geometry import Polygon
    a = lm_line(-KERB_OFF)
    b = lm_line(-KERB_OFF + width)
    return Polygon(a + b[::-1]).buffer(0)


# the ferry berth south of the Stella Maris column (owner's photos IMG_4223-4226, LiDAR): the boarding apron climbs
# from the road at the kerb (0.83 m) to the quay edge (~1.6 m), asphalt, the last stretch a steel plate. In the
# promenade frame: from the south side of the column square to the pier road, from the kerb
# to the water (clipped by the coastline). Owner 2026-12-18: the whole boarding apron (passerella
# del traghetto) shifted 2 m to the left/north with the square's south side and the statue, like
# the ramp before it: both edges 1.83 of station north of the original -648.8 / -641.5, same width.
APRON_Z = (-650.63, -643.33)
APRON_TOP_V = 5.5           # end of the slope; the steel plate from here to the water


def ferry_apron(v_far=14.0):
    from shapely.geometry import Polygon
    k = -KERB_OFF - 0.05
    return Polygon([lm_point(APRON_Z[0], k), lm_point(APRON_Z[0], v_far), lm_point(APRON_Z[1], v_far), lm_point(APRON_Z[1], k)])

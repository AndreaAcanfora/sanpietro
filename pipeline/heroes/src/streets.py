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

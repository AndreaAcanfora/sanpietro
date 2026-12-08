"""Textures of the first stretch of Via Solferino (from Piazza della Repubblica to Via Garibaldi), from the
contributor's photo of December 2026 taken from Via Garibaldi looking south to the square:
- ciottoli.jpg: the middle band of rounded river cobbles set in mortar, 2.27 m wide;
- fascia_granito.jpg: the light granite bands, 21 cm wide, slabs of about 0.9 m, either side of the cobbles;
- lastre_solferino.jpg: the pavements of grey stone slabs, from the granite band to the house fronts;
- grata.jpg: the steel drain grate across the street at Via Garibaldi, 0.665 m deep, frame included, in 0.55 m
  modules of bars along the street.

    .venv/bin/python assets/src/tex_solferino.py <photo.jpg>
    -> client/public/textures/{ciottoli,fascia_granito,lastre_solferino,grata}.jpg

The photo (1659 x 2212, no EXIF) is mapped to the ground with the perspective of the street itself. The edges
of the cobble band meet at the vanishing point (row 680), and the cobbles are 2.27 m wide. The camera is then
about 1.7 m above the ground. A ground point at distance D along the street and s across it (metres, s > 0 to
the right of the photo, that is west) is at row y = 680 + 2872 / D, column x = centre(y) + 0.579 * s * (y - 680).

The check is the street itself. The walls come out 5.38 m apart; the game's outlines give 5.3-5.6 m. The cobbles
end at the square 14.5 m beyond the grate; the street measures 14.4 m. The cobbles come out round, 8-12 cm.

Each texture: light evened out (the photo is at night, under a street lamp), the warm lamp light balanced on the
granite (neutral grey in daylight), the ends cross-faded so it repeats along the street.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import map_coordinates, rotate

OUT = Path(__file__).resolve().parents[2] / "client" / "public" / "textures"

YH, FH, KAPPA = 680.0, 2872.0, 0.579     # horizon row, focal length x camera height (px m), px per m per px below YH
PPM = 300                                  # texture pixels per metre


def centre(y):
    """column of the street's centre line (between the cobble edges) at photo row y"""
    return 933.5 - 0.01065 * (y - 847.0)


def ground(a: np.ndarray, s0, s1, d0, d1, ppm=PPM) -> np.ndarray:
    """the ground patch s0..s1 across x d0..d1 along the street: rows = across (s0 at the top), columns = along"""
    D = d0 + (np.arange(int(round((d1 - d0) * ppm))) + 0.5) / ppm
    S = s0 + (np.arange(int(round((s1 - s0) * ppm))) + 0.5) / ppm
    DD, SS = np.meshgrid(D, S)
    y = YH + FH / DD
    x = centre(y) + SS * KAPPA * (y - YH)
    return np.stack([map_coordinates(a[..., c], [y, x], order=3, mode="nearest") for c in range(3)], -1)


def even_light(a: np.ndarray, radius: float) -> np.ndarray:
    """divide out the slow light gradient (the lamp), keep the mean brightness"""
    lum = a.mean(axis=2)
    blur = np.asarray(Image.fromarray(np.clip(lum, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)
    return a * (lum.mean() / np.maximum(blur, 1.0))[..., None]


def wrap_x(a: np.ndarray, band: int) -> np.ndarray:
    """cross-fade the last `band` columns into the first, so the right edge continues into the left one"""
    w = a.shape[1] - band
    out = a[:, :w].copy()
    t = np.linspace(0, 1, band)[None, :, None]
    out[:, :band] = a[:, w:] * (1 - t) + a[:, :band] * t
    return out


def save(a: np.ndarray, gains, mean: float, name: str, grey: float = 0.0):
    """white balance, then scale to the daylight brightness of the material (mean of the sRGB values); `grey`
    takes that share of the colour out (the cold LED highlights on the stones)"""
    a = a * gains
    a = a * (1 - grey) + a.mean(axis=2, keepdims=True) * grey
    a *= mean / a.mean()
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(OUT / name, quality=88)
    print(name, a.shape[1], "x", a.shape[0])


def main(photo: str):
    a = np.asarray(Image.open(photo).convert("RGB")).astype(np.float32)
    # granite band east of the cobbles (left in the photo): the white reference
    band = even_light(ground(a, -1.335, -1.125, 3.0, 7.6), 40)
    gains = band.reshape(-1, 3).mean(0)
    gains = gains.mean() / gains
    save(wrap_x(band, 96), gains, 150, "fascia_granito.jpg")                    # 4.28 m x 0.21 m
    # cobbles: beyond the inspection cover by the grate, near enough to be sharp
    cob = even_light(ground(a, -1.125, 1.145, 3.25, 5.65), 70)
    save(wrap_x(cob, 96), gains, 112, "ciottoli.jpg", grey=0.35)                          # 2.08 m x 2.27 m
    # pavement east (left in the photo), wall to the granite band
    pav = even_light(ground(a, -2.6, -1.335, 5.3, 8.6), 70)
    pav[0:78, 650:795] = pav[0:78, 505:650]    # an inspection cover by the wall: covered with the slabs beside it
    save(wrap_x(pav, 96), gains, 122, "lastre_solferino.jpg", grey=0.2)                  # 2.98 m x 1.27 m
    # grate: 400 px/m, straightened (it lies 3.9 degrees off square to the street), cut on its frame; turned so the
    # rows run along the street (the bars) and the columns across it
    g = ground(a, -1.1, 1.1, 1.98, 2.82, 400)
    g = rotate(g, -3.9, axes=(1, 0), reshape=False, order=3, mode="nearest")
    g = even_light(g, 40)                       # 10 cm: the lamp light, not the bars (2.6 cm apart)
    g = g[212:652, 40:306]                      # two 0.55 m modules, cut on their joints; frame to frame, 0.665 m
    g = np.transpose(g, (1, 0, 2))              # rows: north (Via Garibaldi) at the top
    save(g, gains, 62, "grata.jpg")                                            # 1.1 m x 0.665 m


if __name__ == "__main__":
    main(sys.argv[1])

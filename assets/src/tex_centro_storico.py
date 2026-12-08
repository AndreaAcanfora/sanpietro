"""Textures of the old-town streets from the contributor's photo of a Carloforte pavement (December 2026):
- the 1 m pavement of rectangular porphyry setts along the houses;
- the granite kerb strip;
- (the cubetti in fan arcs are drawn by the shader, in the colours of the same photo.)

    .venv/bin/python assets/src/tex_centro_storico.py <photo.jpg>
    -> client/public/textures/marciapiede.jpg, client/public/textures/cordolo.jpg

The corners below are pixels of the 1659 x 2212 photo. Each crop is cut on joints, so the tile repeats with no
seam:
- Pavement: four columns of setts, from the joint at the wall to the joint at the kerb. One tile is
  1.1 m along the street and 1.0 m across.
- Kerb: from the joint under the setts to the joint over the cubetti. One tile is 1.8 x 0.15 m; its ends are
  cross-faded, and the yellow paint marks are greyed.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

OUT = Path(__file__).resolve().parents[2] / "client" / "public" / "textures"

# (top-left, top-right, bottom-right, bottom-left), photo pixels
PAVEMENT = [(175, 100), (935, 97), (1080, 885), (182, 940)]
KERB = [(200, 935), (1640, 872), (1640, 985), (200, 1045)]


def rectify(im: Image.Image, quad, w: int, h: int) -> Image.Image:
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = quad
    # PIL QUAD: upper-left, lower-left, lower-right, upper-right
    return im.transform((w, h), Image.QUAD, (x0, y0, x3, y3, x2, y2, x1, y1), Image.BICUBIC)


def even_light(img: Image.Image, radius: float) -> Image.Image:
    """divide out the slow light gradient (sun and shade across the photo), keep the mean brightness"""
    a = np.asarray(img).astype(np.float32)
    lum = np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)
    a *= (lum.mean() / np.maximum(lum, 1.0))[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def grey_paint(img: Image.Image) -> Image.Image:
    """yellow paint marks on the kerb -> the stone's grey (keep their brightness, drop the colour)"""
    hsv = np.asarray(img.convert("HSV")).astype(np.float32)
    rgb = np.asarray(img).astype(np.float32)
    yellow = (hsv[..., 0] > 20) & (hsv[..., 0] < 45) & (hsv[..., 1] > 90)
    mask = np.asarray(Image.fromarray((yellow * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))) / 255.0
    grey = rgb.mean(axis=2, keepdims=True) * np.array([1.0, 0.96, 0.9]) * 0.85
    out = rgb * (1 - mask[..., None]) + grey * mask[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def wrap_x(img: Image.Image, band: int) -> Image.Image:
    """cross-fade the last `band` columns into the first, so the right edge continues into the left one"""
    a = np.asarray(img).astype(np.float32)
    w = a.shape[1] - band
    out = a[:, :w].copy()
    t = np.linspace(0, 1, band)[None, :, None]
    out[:, :band] = a[:, w:] * (1 - t) + a[:, :band] * t
    return Image.fromarray(out.astype(np.uint8))


def main(photo: str):
    im = ImageOps.exif_transpose(Image.open(photo)).convert("RGB")
    pav = rectify(im, PAVEMENT, 1024, 931)
    pav = even_light(pav, 120)
    pav.paste(pav.crop((80, 34, 160, 66)), (80, 0))       # a cigarette butt by the wall: covered with the stone below it
    pav.save(OUT / "marciapiede.jpg", quality=88)
    kerb = rectify(im, KERB, 1024 + 96, 128)
    kerb = grey_paint(even_light(kerb, 60))
    wrap_x(kerb, 96).save(OUT / "cordolo.jpg", quality=88)
    print("marciapiede.jpg", pav.size, "cordolo.jpg")


if __name__ == "__main__":
    main(sys.argv[1])

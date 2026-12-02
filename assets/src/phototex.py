"""Rectified photo textures: cut an object (door, window, sign...) out of a photo by its four corners and
straighten it to a front view. Reusable for any hand-made model.

    from phototex import rectify
    img = rectify("photo.jpg", [(x_tl, y_tl), (x_tr, y_tr), (x_br, y_br), (x_bl, y_bl)], width_m, height_m)

Corners are in pixels of the EXIF-rotated photo (read them with scripts/grid_photo.py). The output keeps
the real aspect ratio at `px_per_m` (default 400 px/m, capped at 2048 px)."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageFilter, ImageOps

UPLOADS = Path.home() / ".claude/uploads/6a890a91-82ae-59db-a5e8-e8c2ffe59322"


def rectify(photo, quad, width_m, height_m, px_per_m=400, max_px=2048, even_light=False) -> Image.Image:
    p = Path(photo)
    if not p.exists():
        p = UPLOADS / photo
    im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
    w = int(min(max_px, width_m * px_per_m)); h = int(min(max_px, height_m * px_per_m))
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = quad
    # PIL QUAD order: upper-left, lower-left, lower-right, upper-right
    out = im.transform((w, h), Image.QUAD, (x0, y0, x3, y3, x2, y2, x1, y1), Image.BICUBIC)
    if even_light:
        g = out.convert("L").filter(ImageFilter.GaussianBlur(max(w, h) / 6))
        mean = sum(g.getdata()) / (w * h)
        out = Image.eval(out, lambda v: v)  # copy
        px, gp = out.load(), g.load()
        for yy in range(h):
            for xx in range(w):
                k = mean / max(gp[xx, yy], 1)
                r, gg, b = px[xx, yy]
                px[xx, yy] = (min(255, int(r * k)), min(255, int(gg * k)), min(255, int(b * k)))
    return as_jpeg(out)


def as_jpeg(img: Image.Image, quality=85) -> Image.Image:
    """Re-open as JPEG, so glTF exporters embed it as JPEG (several times smaller than PNG)."""
    import io
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=quality)
    buf.seek(0)
    out = Image.open(buf)
    out.load()
    return out

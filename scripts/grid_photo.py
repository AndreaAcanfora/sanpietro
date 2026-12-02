"""Overlay a labelled pixel grid on photos (EXIF-rotated), to read corner coordinates for phototex.py.

    .venv/bin/python scripts/grid_photo.py OUT_DIR PHOTO [PHOTO ...] [--step 100] [--width 1000]

Labels are in ORIGINAL (rotated) pixel coordinates, so they can be pasted into a phototex spec."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps


def main():
    args = sys.argv[1:]
    step = int(args[args.index("--step") + 1]) if "--step" in args else 100
    width = int(args[args.index("--width") + 1]) if "--width" in args else 1000
    args = [a for i, a in enumerate(args) if a not in ("--step", "--width") and (i == 0 or args[i - 1] not in ("--step", "--width"))]
    out = Path(args[0]); out.mkdir(parents=True, exist_ok=True)
    for p in args[1:]:
        im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
        k = width / im.width
        sm = im.resize((width, int(im.height * k)))
        d = ImageDraw.Draw(sm)
        for x in range(0, im.width, step):
            X = x * k; major = x % (step * 5) == 0
            d.line([(X, 0), (X, sm.height)], fill=(255, 255, 0) if major else (255, 120, 0), width=1)
            if major: d.text((X + 2, 2), str(x), fill=(255, 255, 0))
        for y in range(0, im.height, step):
            Y = y * k; major = y % (step * 5) == 0
            d.line([(0, Y), (width, Y)], fill=(255, 255, 0) if major else (255, 120, 0), width=1)
            if major: d.text((2, Y + 2), str(y), fill=(255, 255, 0))
        name = Path(p).stem + "_grid.jpg"
        sm.save(out / name, quality=85)
        print(out / name, im.size)


if __name__ == "__main__":
    main()

"""Photographic wall/floor textures for Via Caprera 51a, cropped from Danilo's own videos.

The interior (caprera_interior.glb.b64, proportions approved by Danilo after PR #197-#200) shipped with
synthetic plaster/tile textures. This script replaces five of them with real photographic crops from
Danilo's five room videos (10 December 2026, CC BY-SA 4.0), without touching geometry, layout,
proportions, materials or UVs: only the image bytes of the five textures below change, in place in the
GLB binary chunk (same image count, same PNG format, every other buffer byte identical).

Crops (frames are 576x1024 portrait; boxes are x0,y0,x1,y1 in frame pixels, chosen on clean areas with
no people, faces, objects or text):

  pavimento               V5 spin bike/machines, t=13.5 s, one whole floor tile between its grout lines,
                          perspective-rectified from quad (202,735) (385,713) (365,848) (225,855) and
                          repeated 2x2, grout lines on the left/top edges of each tile copy.
  parete_bianca_intonaco  V3 rack/sofa, t=52.5 s, white wall above the shelf, crop (220,70,460,310).
  parete_lilla_intonaco   V5 spin bike/machines, t=15.5 s, lilac wall above the leg bench,
                          crop (80,15,440,375).
  piastrelle_pietra_bagno V1 bathroom, t=25.5 s, dark split-stone wall left of the corner,
                          crop (15,130,275,450).
  pavimento_bagno_grigio  V1 bathroom, t=10.5 s, light grey floor tile left of the bath mat,
                          crop (55,785,170,900).

Each crop is illumination-flattened (divided by a heavily blurred copy, so the video's light gradient
and vignette go but the real plaster/stone/tile grain stays), colour-corrected to the mean of the
texture it replaces, and made tileable (the floor tile repeated 2x2, wrap crossfade for the rest).
Sizes stay at or below the asset's 512 px texture cap.

The videos are Danilo's and are not in the repository, so their paths are arguments:

  python3 assets/src/houses/caprera_video_textures.py --v1 V1.mp4 --v3 V3.mp4 --v5 V5.mp4
      [--glb-b64 assets/src/houses/caprera_interior.glb.b64] [--preview-dir DIR]

Needs ffmpeg on PATH, numpy and Pillow. It validates before writing: material -> texture mapping,
node/mesh/image counts, world bounds and every non-image byte unchanged.
"""
from __future__ import annotations

import argparse
import base64
import copy
import io
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

HERE = Path(__file__).resolve().parent

# material name -> (expected texture index, video key, frame time s, crop box or rectify quad,
#                   rotate degrees about centre or None, output size, flatten strength, target mean RGB)
SPECS = {
    "pavimento": (13, "v5", 13.5, ("quad", [(202, 735), (385, 713), (365, 848), (225, 855)]),
                  None, 384, 0.30, (208, 176, 150)),
    "parete_bianca_intonaco": (34, "v3", 52.5, ("crop", (220, 70, 460, 310)),
                               None, 256, 0.85, (238, 234, 226)),
    "parete_lilla_intonaco": (35, "v5", 15.5, ("crop", (80, 15, 440, 375)),
                              None, 256, 0.85, (166, 146, 204)),
    "piastrelle_pietra_bagno": (37, "v1", 25.5, ("crop", (15, 130, 275, 450)),
                                None, 512, 0.30, (106, 99, 93)),
    "pavimento_bagno_grigio": (38, "v1", 10.5, ("crop", (55, 785, 170, 900)),
                               None, 256, 0.35, (193, 191, 189)),
}


# ------------------------------------------------------------------------------------------- textures
def frame(video: Path, at: float, tmp: Path) -> Image.Image:
    out = tmp / f"{video.stem}_{at}.png"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", str(at), "-i", str(video),
                    "-frames:v", "1", str(out)], check=True)
    return Image.open(out).convert("RGB")


def flatten(im: Image.Image, strength: float, target: tuple) -> Image.Image:
    """Remove the low-frequency light gradient, keep the grain, land on the target mean colour."""
    a = np.asarray(im).astype(np.float32)
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(max(8, im.width // 8)))).astype(np.float32)
    flat = a / np.maximum(blur, 1.0) ** strength * np.array(target, dtype=np.float32) ** strength
    for _ in range(3):
        flat = np.clip(flat * np.array(target) / np.maximum(flat.reshape(-1, 3).mean(0), 1.0), 0, 255)
    return Image.fromarray(flat.astype(np.uint8))


def seamless(im: Image.Image) -> Image.Image:
    """Wrap-crossfade: blend with the half-rolled copy per axis, so opposite edges match."""
    a = np.asarray(im).astype(np.float32)
    for axis in (1, 0):
        n = a.shape[axis]
        w = 0.5 + 0.5 * np.cos(2 * np.pi * (np.arange(n) / n - 0.5))
        shape = [1, 1, 1]
        shape[axis] = n
        a = np.roll(a, n // 2, axis=axis) * (1 - w.reshape(shape)) + a * w.reshape(shape)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def perspective_coeffs(quad: list, w: int, h: int) -> list:
    """Coefficients mapping output pixels of a w x h rectification back into the frame quad."""
    rect = [(0, 0), (w, 0), (w, h), (0, h)]
    matrix = []
    for (x, y), (u, v) in zip(rect, quad):
        matrix.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        matrix.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    return list(np.linalg.solve(np.array(matrix, dtype=float), np.array(quad).reshape(8)))


def make_texture(spec: tuple, videos: dict, tmp: Path) -> Image.Image:
    _, key, at, (kind, box), rotate, size, strength, target = spec
    im = frame(videos[key], at, tmp)
    if rotate:
        im = im.rotate(rotate[0], resample=Image.BICUBIC, center=rotate[1])
    if kind == "quad":  # one floor tile, rectified, repeated 2x2 (grout on left/top edges)
        half = size // 2
        tile = im.transform((half, half), Image.PERSPECTIVE, perspective_coeffs(box, half, half),
                            Image.BICUBIC)
        tile = flatten(tile, strength, target)
        out = Image.new("RGB", (size, size))
        for yy in range(2):
            for xx in range(2):
                out.paste(tile, (xx * half, yy * half))
    else:
        out = seamless(flatten(im.crop(box).resize((size, size), Image.LANCZOS), strength, target))
    out = ImageEnhance.Contrast(out).enhance(1.04)
    return out.filter(ImageFilter.UnsharpMask(radius=2, percent=55, threshold=2))


# ------------------------------------------------------------------------------------------- GLB surgery
def parse_glb(data: bytes) -> tuple[dict, bytes]:
    magic, version, length = struct.unpack("<III", data[:12])
    assert magic == 0x46546C67 and version == 2 and length == len(data), "not a GLB 2.0 file"
    json_len, json_type = struct.unpack("<I4s", data[12:20])
    assert json_type == b"JSON"
    gltf = json.loads(data[20:20 + json_len])
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack("<I4s", data[bin_off:bin_off + 8])
    assert bin_type == b"BIN\x00" and bin_off + 8 + bin_len == len(data)
    return gltf, data[bin_off + 8:]


def build_glb(gltf: dict, binary: bytes) -> bytes:
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    binary = binary + b"\x00" * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    return (struct.pack("<III", 0x46546C67, 2, total)
            + struct.pack("<I4s", len(js), b"JSON") + js
            + struct.pack("<I4s", len(binary), b"BIN\x00") + binary)


def replace_images(gltf: dict, binary: bytes, new_png: dict) -> tuple[dict, bytes]:
    """Splice new PNG bytes over the given image indices; shift later bufferView offsets to match."""
    gltf = copy.deepcopy(gltf)
    spans = []
    for image_idx, png in new_png.items():
        bv = gltf["bufferViews"][gltf["images"][image_idx]["bufferView"]]
        assert gltf["images"][image_idx]["mimeType"] == "image/png"
        spans.append((bv.get("byteOffset", 0), bv["byteLength"], image_idx, png))
    spans.sort()
    out, cursor, shift = bytearray(), 0, 0
    for start, old_len, image_idx, png in spans:
        assert start >= cursor, "image bufferViews overlap"
        out += binary[cursor:start]
        out += png + b"\x00" * (-len(png) % 4)  # keep the next view 4-byte aligned
        bv = gltf["bufferViews"][gltf["images"][image_idx]["bufferView"]]
        bv["byteOffset"] = start + shift
        bv["byteLength"] = len(png)
        shift += len(png) + (-len(png) % 4) - old_len
        cursor = start + old_len
    out += binary[cursor:]
    # every bufferView that sat after a replaced image moves by the accumulated shift before it
    for i, bv in enumerate(gltf["bufferViews"]):
        start = bv.get("byteOffset", 0)
        if any(gltf["images"][idx]["bufferView"] == i for idx in new_png):
            continue
        delta = sum(len(png) + (-len(png) % 4) - old_len
                    for s, old_len, _, png in spans if s + old_len <= start)
        if delta:
            bv["byteOffset"] = start + delta
    gltf["buffers"][0]["byteLength"] = len(out)
    return gltf, bytes(out)


def world_bounds(gltf: dict, binary: bytes) -> tuple[np.ndarray, np.ndarray]:
    def accessor(i: int) -> np.ndarray:
        a = gltf["accessors"][i]
        bv = gltf["bufferViews"][a["bufferView"]]
        dtype = {5126: "f4", 5123: "u2", 5125: "u4", 5121: "u1"}[a["componentType"]]
        ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", np.dtype(dtype).itemsize * ncomp)
        raw = np.frombuffer(binary, dtype=np.uint8, count=stride * a["count"], offset=off)
        return raw.reshape(a["count"], stride)[:, :np.dtype(dtype).itemsize * ncomp] \
            .copy().view(dtype).reshape(a["count"], ncomp)

    lo, hi = np.full(3, np.inf), np.full(3, -np.inf)

    def walk(node_idx: int, parent: np.ndarray) -> None:
        nonlocal lo, hi
        node = gltf["nodes"][node_idx]
        if "matrix" in node:
            local = np.array(node["matrix"], dtype=float).reshape(4, 4).T  # glTF is column-major
        else:
            local = np.eye(4)
            local[:3, 3] = node.get("translation", [0, 0, 0])
            if "rotation" in node:
                x, y, z, w = node["rotation"]
                local[:3, :3] = np.array([
                    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            local[:3, :3] = local[:3, :3] @ np.diag(node.get("scale", [1, 1, 1]))
        world = parent @ local
        if "mesh" in node:
            for prim in gltf["meshes"][node["mesh"]]["primitives"]:
                pos = accessor(prim["attributes"]["POSITION"]).astype(float)
                pos = pos @ world[:3, :3].T + world[:3, 3]
                lo, hi = np.minimum(lo, pos.min(0)), np.maximum(hi, pos.max(0))
        for child in node.get("children", []):
            walk(child, world)

    for root in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        walk(root, np.eye(4))
    return lo, hi


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    for key in ("v1", "v3", "v5"):
        ap.add_argument(f"--{key}", required=True, type=Path, help=f"Danilo's {key.upper()} video")
    ap.add_argument("--glb-b64", type=Path, default=HERE / "caprera_interior.glb.b64")
    ap.add_argument("--preview-dir", type=Path, help="also save the five textures as PNGs here")
    args = ap.parse_args()
    videos = {"v1": args.v1, "v3": args.v3, "v5": args.v5}

    data = base64.b64decode(args.glb_b64.read_text())
    gltf, binary = parse_glb(data)
    bounds_before = world_bounds(gltf, binary)

    new_png = {}
    with tempfile.TemporaryDirectory() as tmp:
        for name, spec in SPECS.items():
            material = next(m for m in gltf["materials"] if m.get("name") == name)
            tex_idx = material["pbrMetallicRoughness"]["baseColorTexture"]["index"]
            assert tex_idx == spec[0], f"{name}: texture {tex_idx}, expected {spec[0]}"
            image_idx = gltf["textures"][tex_idx]["source"]
            tex = make_texture(spec, videos, Path(tmp))
            buf = io.BytesIO()
            tex.save(buf, "PNG", optimize=True)
            new_png[image_idx] = buf.getvalue()
            if args.preview_dir:
                args.preview_dir.mkdir(parents=True, exist_ok=True)
                tex.save(args.preview_dir / f"{name}.png")
            print(f"{name}: texture {tex_idx} image {image_idx} {tex.width}x{tex.height} "
                  f"mean {np.asarray(tex).reshape(-1, 3).mean(0).round(1)} {len(buf.getvalue())} B")

    new_gltf, new_binary = replace_images(gltf, binary, new_png)
    rebuilt = build_glb(new_gltf, new_binary)

    # validate: parses, counts and bounds unchanged, JSON identical but for bufferViews/buffers,
    # and every non-image byte of the binary chunk identical and in place
    check_gltf, check_binary = parse_glb(rebuilt)
    for key in ("nodes", "meshes", "materials", "textures", "images", "accessors"):
        assert len(check_gltf[key]) == len(gltf[key]), key
    strip = lambda g: {k: v for k, v in g.items() if k not in ("bufferViews", "buffers")}
    assert strip(check_gltf) == strip(gltf), "JSON changed beyond bufferViews/buffers"
    bounds_after = world_bounds(check_gltf, check_binary)
    assert np.allclose(bounds_before[0], bounds_after[0]) and np.allclose(bounds_before[1], bounds_after[1])
    image_bvs = {gltf["images"][i]["bufferView"] for i in new_png}
    for i, bv in enumerate(gltf["bufferViews"]):
        if i in image_bvs:
            continue
        old = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        nbv = check_gltf["bufferViews"][i]
        new = check_binary[nbv.get("byteOffset", 0):nbv.get("byteOffset", 0) + nbv["byteLength"]]
        assert old == new, f"bufferView {i} changed"
    print(f"validated: {len(check_gltf['nodes'])} nodes, {len(check_gltf['meshes'])} meshes, "
          f"{len(check_gltf['images'])} images, bounds {bounds_after[0].round(3)} .. "
          f"{bounds_after[1].round(3)}, GLB {len(data)} -> {len(rebuilt)} B")

    encoded = base64.encodebytes(rebuilt).decode()  # 76-column lines, as the asset is stored
    args.glb_b64.write_text(encoded)
    print(f"wrote {args.glb_b64}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

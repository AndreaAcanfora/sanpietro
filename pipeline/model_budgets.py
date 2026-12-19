"""Performance budgets for the 3D models (step 1f of the performance plan, see also issue #142).

Every model a contribution adds is checked by the tests (pipeline/tests/test_model_budgets.py) and by
``python pipeline/model_budgets.py``, which prints the heaviest ones. A model over its budget fails the CI with the
reason, so a heavy model is noticed before it is merged: split it, lower its triangles (a light copy for distance),
merge its materials or shrink its textures.
"""
from __future__ import annotations

import io
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# what a single model may cost: triangles, materials (each a draw call per copy), the largest texture side, file size
BUDGETS = {
    "models": {"triangles": 150_000, "materials": 64, "texture_px": 2048, "megabytes": 6.0},    # assets/models/*/model.glb
    "library": {"triangles": 20_000, "materials": 16, "texture_px": 1024, "megabytes": 1.5},    # assets/library/*.glb
}


def glb_stats(path: Path) -> dict:
    """triangles, materials, largest texture side (px) and size of a GLB file"""
    from PIL import Image
    b = path.read_bytes()
    jl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bin0 = 20 + jl + 8
    tris = 0
    for m in j.get("meshes", []):
        for p in m["primitives"]:
            acc = j["accessors"][p["indices"]] if "indices" in p else j["accessors"][p["attributes"]["POSITION"]]
            tris += acc["count"] // 3
    tex = 0
    for im in j.get("images", []):
        if "bufferView" in im:
            bv = j["bufferViews"][im["bufferView"]]
            off = bin0 + bv.get("byteOffset", 0)
            w, h = Image.open(io.BytesIO(b[off:off + bv["byteLength"]])).size
            tex = max(tex, w, h)
    return {"triangles": tris, "materials": len(j.get("materials", [])), "texture_px": tex, "megabytes": round(len(b) / 1e6, 2)}


def all_models() -> list[tuple[str, str, Path]]:
    """(kind, name, path) of every committed model: community models and library assets (not their light copies).

    Models generated at publish time are gitignored (see .gitignore): they exist only on a
    machine that has built them, so including them made this check pass in a fresh CI
    checkout and fail locally after a publish build, on the same commit."""
    ignored = set()
    for line in (ROOT / ".gitignore").read_text().splitlines():
        parts = line.strip().split("/")
        if parts[:2] == ["assets", "models"] and len(parts) >= 3:
            ignored.add(parts[2])
    out = [("models", p.parent.name, p) for p in sorted((ROOT / "assets" / "models").glob("*/model.glb"))
           if p.parent.name not in ignored]
    out += [("library", p.stem, p) for p in sorted((ROOT / "assets" / "library").glob("*.glb")) if not p.stem.endswith("_lo")]
    return out


def over_budget(kind: str, stats: dict) -> list[str]:
    b = BUDGETS[kind]
    return [f"{k} {stats[k]} > {b[k]}" for k in b if stats[k] > b[k]]


def light_copy_heavier(name: str) -> str | None:
    """a library asset's light copy (<name>_lo.glb, drawn beyond 35 m) must not have more triangles than the asset"""
    lo = ROOT / "assets" / "library" / f"{name}_lo.glb"
    if not lo.exists():
        return None
    full, light = glb_stats(ROOT / "assets" / "library" / f"{name}.glb")["triangles"], glb_stats(lo)["triangles"]
    return f"light copy {light} triangles > {full}" if light > full else None


if __name__ == "__main__":
    rows = [(kind, name, glb_stats(p)) for kind, name, p in all_models()]
    rows.sort(key=lambda r: -r[2]["triangles"])
    for kind, name, s in rows[:15]:
        flag = "; ".join(over_budget(kind, s)) or "ok"
        print(f"{kind:8s} {name:32s} {s['triangles']:8d} tris {s['materials']:3d} mats {s['texture_px']:5d} px {s['megabytes']:5.2f} MB  {flag}")

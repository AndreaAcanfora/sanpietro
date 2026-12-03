"""Make a (skinned) GLB light enough for phones: simplify every triangle mesh with meshoptimizer (keeps all
vertex attributes, so skin weights survive), drop unused vertices, shrink textures to MAX px as JPEG.

    .venv/bin/python scripts/optimize_glb.py IN.glb OUT.glb [--ratio 0.12] [--error 0.01] [--max 1024]"""
import io, json, struct, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def arg(name, default):
    a = sys.argv
    return type(default)(a[a.index(name) + 1]) if name in a else default


def main():
    src, dst = sys.argv[1], sys.argv[2]
    ratio, err, mx = arg("--ratio", 0.12), arg("--error", 0.01), arg("--max", 1024)
    d = Path(src).read_bytes()
    jl = struct.unpack("<I", d[12:16])[0]
    g = json.loads(d[20:20 + jl])
    binoff = 20 + jl + 8
    blob = d[binoff:binoff + struct.unpack("<I", d[20 + jl:24 + jl])[0]]

    def read(ai):
        a = g["accessors"][ai]; bv = g["bufferViews"][a["bufferView"]]
        dt = np.dtype(CT[a["componentType"]]); n = NC[a["type"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0); stride = bv.get("byteStride", dt.itemsize * n)
        raw = np.frombuffer(blob, np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * n, offset=start)
        rows = np.lib.stride_tricks.as_strided(raw, (a["count"], dt.itemsize * n), (stride, 1))
        return rows.copy().view(dt).reshape(a["count"], n) if n > 1 else rows.copy().view(dt).reshape(-1)

    views = []          # new buffer views: list of bytes
    def add_view(data: bytes, target=None):
        views.append((data, target)); return len(views) - 1

    # keep every existing buffer view's bytes (re-pointed later), we only replace accessors of simplified prims
    old = [blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]] for bv in g["bufferViews"]]
    vmap = {i: add_view(b, g["bufferViews"][i].get("target")) for i, b in enumerate(old)}
    strides = {vmap[i]: bv["byteStride"] for i, bv in enumerate(g["bufferViews"]) if "byteStride" in bv}
    for a in g["accessors"]:
        if "bufferView" in a: a["bufferView"] = vmap[a["bufferView"]]

    for m in g["meshes"]:
        for p in m["primitives"]:
            if p.get("mode", 4) != 4 or "indices" not in p or p.get("targets"): continue
            idx = read(p["indices"]).astype(np.uint32); pos = read(p["attributes"]["POSITION"]).astype(np.float32)
            with tempfile.TemporaryDirectory() as t:
                (Path(t) / "i").write_bytes(idx.tobytes()); (Path(t) / "p").write_bytes(pos.tobytes())
                r = subprocess.run(["node", str(ROOT / "scripts/simplify.mjs"), f"{t}/i", f"{t}/p", f"{t}/o", str(ratio), str(err)],
                                   capture_output=True, text=True, check=True)
                print(m.get("name"), r.stdout.strip())
                new = np.frombuffer((Path(t) / "o").read_bytes(), np.uint32)
            used = np.unique(new); remap = np.full(len(pos), 0, np.uint32); remap[used] = np.arange(len(used), dtype=np.uint32)
            for k, ai in list(p["attributes"].items()):
                arr = read(ai)[used]; a = dict(g["accessors"][ai]); a.pop("byteOffset", None); a.pop("sparse", None)
                a["bufferView"] = add_view(np.ascontiguousarray(arr).tobytes(), 34962); a["count"] = len(used)
                if "min" in a and k == "POSITION": a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
                g["accessors"].append(a); p["attributes"][k] = len(g["accessors"]) - 1
            ni = remap[new].astype(np.uint16 if len(used) < 65536 else np.uint32)
            g["accessors"].append({"bufferView": add_view(ni.tobytes(), 34963), "componentType": 5123 if ni.dtype == np.uint16 else 5125,
                                   "count": len(ni), "type": "SCALAR"})
            p["indices"] = len(g["accessors"]) - 1

    for im in g.get("images", []):
        if "bufferView" not in im: continue
        data, t = views[im["bufferView"]]
        pic = Image.open(io.BytesIO(data)); pic.load()
        if max(pic.size) > mx: pic.thumbnail((mx, mx), Image.LANCZOS)
        buf = io.BytesIO(); pic.convert("RGB").save(buf, "JPEG", quality=85)
        views[im["bufferView"]] = (buf.getvalue(), None); im["mimeType"] = "image/jpeg"

    used_acc = set()
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("indices", "inverseBindMatrices", "input", "output") and isinstance(v, int): used_acc.add(v)
                elif k == "attributes": used_acc.update(v.values())
                else: walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk({k: v for k, v in g.items() if k != "accessors"})
    for i, a in enumerate(g["accessors"]):          # accessors left over by the simplification: emptied
        if i not in used_acc and "bufferView" in a:
            a.pop("bufferView"); a.pop("min", None); a.pop("max", None); a["count"] = 1
    # drop views no accessor/image references any more, then pack
    ref = {g["accessors"][i]["bufferView"] for i in used_acc if "bufferView" in g["accessors"][i]} | {i["bufferView"] for i in g.get("images", []) if "bufferView" in i}
    out, bvs, newid = bytearray(), [], {}
    for i, (data, target) in enumerate(views):
        if i not in ref: continue
        while len(out) % 4: out.append(0)
        bv = {"buffer": 0, "byteOffset": len(out), "byteLength": len(data)}
        if target: bv["target"] = target
        if i in strides: bv["byteStride"] = strides[i]
        newid[i] = len(bvs); bvs.append(bv); out += data
    for a in g["accessors"]:
        if "bufferView" in a: a["bufferView"] = newid[a["bufferView"]]
    for im in g.get("images", []):
        if "bufferView" in im: im["bufferView"] = newid[im["bufferView"]]
    g["bufferViews"] = bvs; g["buffers"] = [{"byteLength": len(out)}]
    js = json.dumps(g, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    while len(out) % 4: out.append(0)
    total = 12 + 8 + len(js) + 8 + len(out)
    Path(dst).write_bytes(struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js +
                          struct.pack("<II", len(out), 0x004E4942) + bytes(out))
    print(f"{Path(src).stat().st_size / 1e6:.1f} MB -> {Path(dst).stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()

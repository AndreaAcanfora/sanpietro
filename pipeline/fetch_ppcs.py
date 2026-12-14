"""Download the PPCS documents into data/raw/ppcs (cached, git-ignored).

Run from pipeline/:  ../.venv/bin/python fetch_ppcs.py
Writes data/raw/ppcs/manifest.json with URL, HTTP status, size and sha256
for every document, including the ones that currently fail (the All. B1
UMI table and the elaborati/documenti/cataloghi archives): an honest,
dated record of what is downloadable, refreshed on every run.
"""
from __future__ import annotations

from common import RAW
from ppcs import fetch_documents


def main() -> None:
    manifest = fetch_documents(RAW / "ppcs")
    for e in manifest:
        state = "cached" if e["cached"] else (e["error"] or f"HTTP {e['status']}")
        size = f"{e['bytes']} B" if e["bytes"] else "-"
        print(f"{e['id']:24} {state:28} {size:>12}  {e['url']}")
    ok = sum(1 for e in manifest if e["bytes"])
    print(f"{ok}/{len(manifest)} documents in {RAW / 'ppcs'} (manifest.json written)")


if __name__ == "__main__":
    main()

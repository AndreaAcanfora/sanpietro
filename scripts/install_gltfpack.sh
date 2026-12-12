#!/bin/sh
# Install the native gltfpack: meshoptimizer's release build, which has the BasisU encoder that turns the textures of
# the published models into KTX2 (scripts/compress_glb.mjs; the npm gltfpack has none). Linux x86-64, as the release
# (on another machine build it from the same sources: github.com/zeux/meshoptimizer, gltfpack/README.md), checked
# against the release's SHA-256.
#   scripts/install_gltfpack.sh DIR      puts DIR/gltfpack (then add DIR to the PATH, or set GLTFPACK=DIR/gltfpack)
set -eu
VERSION=1.3
SHA256=0666d9dc40d60fe5b9a45f3fc24f8e6ca87112974bd5de9ca57152aa13d06017
dir=${1:?usage: install_gltfpack.sh DIR}
mkdir -p "$dir"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/gltfpack.zip" "https://github.com/zeux/meshoptimizer/releases/download/v$VERSION/gltfpack-ubuntu.zip"
echo "$SHA256  $tmp/gltfpack.zip" | sha256sum -c -
unzip -o -q "$tmp/gltfpack.zip" gltfpack -d "$dir"
chmod +x "$dir/gltfpack"
"$dir/gltfpack" -v

PY := .venv/bin/python
P := cd pipeline &&

.PHONY: venv world world-release fetch mosaic terrain buildings places details lights hero library models client dev test

venv:
	uv venv .venv && uv pip install --python $(PY) -r pipeline/requirements.txt

# Full world rebuild: downloads are cached in data/raw, so reruns are fast.
world: fetch mosaic terrain buildings places details lights library hero models

# Contributors: the published world (~210 MB) instead of building it, enough for models, photos and screenshots.
# Building corrections and hero areas still need `make world`.
WORLD_TAG ?= $(shell sed -n 's/^ *WORLD_TAG: *//p' .github/workflows/pages.yml)
world-release:
	mkdir -p data client/public
	curl -fL -o data/world.tar https://github.com/AndreaAcanfora/sanpietro/releases/download/$(WORLD_TAG)/world.tar
	tar xf data/world.tar -C client/public
	$(P) ../$(PY) build_models.py

fetch:     ; $(P) ../$(PY) fetch.py
mosaic:    ; $(P) ../$(PY) mosaic.py
terrain:   ; $(P) ../$(PY) build_terrain.py
buildings: ; $(P) ../$(PY) build_buildings.py && ../$(PY) build_collision.py
places:    ; $(P) ../$(PY) build_places.py
details:   ; $(P) ../$(PY) build_details.py
lights:    ; $(P) ../$(PY) build_lights.py
hero:      ; $(P) ../$(PY) build_hero.py
library:   ; $(PY) assets/src/library.py
models:    ; $(P) ../$(PY) build_models.py

client:
	cd client && npm ci

dev:
	cd client && npx vite

test:
	$(PY) -m pytest -q pipeline/tests
	cd client && npx vitest run && npx tsc --noEmit

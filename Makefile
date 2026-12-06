PY := .venv/bin/python
P := cd pipeline &&

.PHONY: venv world fetch mosaic terrain buildings places details lights hero library models client dev test

venv:
	uv venv .venv && uv pip install --python $(PY) -r pipeline/requirements.txt

# Full world rebuild: downloads are cached in data/raw, so reruns are fast.
world: fetch mosaic terrain buildings places details lights library hero models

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

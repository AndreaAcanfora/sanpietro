---
name: check-in-game
description: Look at a change in the running game before calling it done - start the local game, open it at a chosen place and viewpoint, take screenshots (also headless, from the same viewpoint as a photo, before and after), and measure positions and heights through window.__game. Use after every visual change to the island, a model, an asset, a detailed area or the game.
---

# Check it in the game

Tests do not see what the player sees. Every visual change is looked at in the game, from the same viewpoint
before and after, and anything that can be measured (a height, a position, where the walker stands) is measured.
Look at every screenshot you take yourself before describing it.

## 1. Run the game

- World data: `make world-release` (the published world, enough for models and the library) or `make world`; after
  changing models run `make models`, after a detailed area `build_hero.py`, after buildings `build_buildings.py`.
- `make dev` starts the dev server on `http://localhost:5173/` with the working tree's code. The production build
  (compressed models, as online) is `cd client && npx vite build && npx vite preview`.
- With the MCP server, `screenshot` does all of this: `from_photo` (the photo's position and heading),
  `building_id`, or `x`/`z`/`yaw_deg`.

## 2. The viewpoint in the URL

`http://localhost:5173/?sync=off&nointro&x=3330.9&z=-816.4&yaw=0.6`

| Parameter | Effect |
| --- | --- |
| `sync=off` | no shared server: your local test does not touch the online map |
| `nointro` | skip the start screen |
| `x`, `z`, `yaw` | where the player stands and faces: x east, z south, yaw in radians, 0 = north, `-1.571` = east, `1.571` = west |
| `pitch` | look up (+) or down (-), radians |
| `y` / `above` | eye height: absolute, or metres above the ground (with `fly` for a view from above) |
| `fly`, `fp` | flying camera; first person (no character in the picture) |
| `dev&time=11&speed=0` | a fixed hour of the day (`time` works with `dev`) |
| `shadows=0`, `near=120` | lighter rendering and a smaller loading radius: faster screenshots on a machine without GPU |
| `asset=<name>` | one library asset alone on a neutral ground (`&yaw=30&dist=4&h=1.5&night`) |
| `quality=low\|medium\|high` | a graphics tier, to check phones and desktops |
| `touch` | the phone controls on a desktop |

## 3. Screenshots

`node scripts/shot.mjs '<url>' out.png 30000` (the last number is how long to wait in ms; `SHOT_W` and `SHOT_H`
set the size). Without a GPU the game renders in software and is slow: use `shadows=0&near=120`, a small window
(`SHOT_W=800 SHOT_H=450`) and wait 30-60 s for models and textures to arrive. Take the "before" picture on `main`
or on the published site (`https://andreaacanfora.github.io/sanpietro/` with the same parameters), the "after"
one on your branch, from the same parameters.

## 4. Measure instead of guessing

In the page (browser console, or `page.evaluate` in a Playwright script) `window.__game` exposes the game:

- `__game.player.pos` is the eye (feet = `pos.y - 1.7`); `__game.player.place(x, z, yaw)` moves the player.
- `__game.terrain.heightAt(x, z)` is the ground; `__game.terrain.floorAt(x, z, feet)` what the walker stands on.
- `__game.scene` is the Three.js scene: find a model's objects by name, read their world bounds.

Typical checks: the eye 1.70 m above a floor; a model's base at the ground height; a pole's bounds taller than
wide; walking into a wall stops at it (hold a key with Playwright `keyboard.down('KeyW')` for a few seconds and
read the position).

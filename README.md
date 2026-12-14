# San Pietro 1:1

The Isola di San Pietro (Carloforte, Sardinia) at 1:1 scale in the browser, built with Three.js
from open data: LiDAR terrain, orthophotos and every building footprint on the island.

**▶ Play it: https://andreaacanfora.github.io/sanpietro/** (desktop: WASD + mouse, M places, Y time of day;
phone: landscape, joystick on the left, drag on the right; on iPhone add it to the Home screen for full screen).
The first load downloads about 30-60 MB around the start point; the rest streams in while you move.

![Carloforte from above](docs/img/carloforte.jpg)

| Street level in Carloforte | Capo Sandalo |
| --- | --- |
| ![street](docs/img/street.jpg) | ![Capo Sandalo](docs/img/capo-sandalo.jpg) |
| **Countryside: dry-stone walls, trees** | **The port** |
| ![countryside](docs/img/campagna.jpg) | ![port](docs/img/porto.jpg) |
| **Sunset, 20:18 in July** | **Night, 22:00** |
| ![sunset](docs/img/tramonto.jpg) | ![night](docs/img/notte.jpg) |
| **Piazza della Repubblica** | **The same at night** |
| ![piazza](docs/img/piazza.jpg) | ![piazza at night](docs/img/piazza-notte.jpg) |

## What is in it (v0.1)

- **Terrain**: the whole island (50.9 km²) from the regional LiDAR 2008 DTM at 1 m, streamed in
  250 m tiles around the player (full detail within ~380 m, 4x coarser up to ~1.1 km) over an
  always-loaded far terrain at 32 m. The sea floor is a simple slope away from the coast.
- **Imagery**: the 2022 coastal orthophoto of Regione Sardegna (~20 cm, resampled to ~0.5 m) on land;
  the patch in the middle of the island the flight does not cover is filled with
  Sentinel-2 cloudless 2016 (10 m), colour-matched. Under the sea the photo is not drawn at all.
- **Buildings**: 4,642 footprints (OpenStreetMap, joined with the regional DBGT 10k for use,
  state and names). Heights come from the LiDAR building DSM; pitched roofs are detected from
  the spread of roof heights. Roof colours are read from the orthophoto, facades use a
  Carloforte palette, and windows, green shutters and doors are drawn by the shader.
  The whole island is ~93k triangles in 62 chunks (8 MB).
- **Ground and roads**: a per-tile mask (asphalt, stone paving, fields, macchia, woods, dirt
  tracks) drives close-range detail in the terrain shader.
- **Walls, fences, port**: 475 km of dry-stone and masonry walls, fences and hedges from the
  regional DBGT, piers, quays and breakwaters, and 1,095 moored boats.
- **Vegetation**: ~214k trees and shrubs found in the LiDAR canopy model, coloured from the photo.
- **Day and night**: the real sun for Carloforte at the current time in Rome (or `?time=`/`?date=`),
  sky, fog and light colours through dawn, day, sunset and night; stars and moonlight; lit
  windows, 2,338 street lamps with light pools on the ground, towns glowing from afar, a
  flashing light on Capo Sandalo.
- **Hero area, Piazza della Repubblica (piazza dei 4 alberi)**: the four trees at the positions
  and crown sizes measured on the 2022 orthophoto, modelled in detail (fluted trunks, limbs,
  ~2,200 leaf cards each); window frames, sills, balconies with wrought-iron railings, string
  courses and cornices on the 22 facades around the square.
- **Game**: first-person walk and free fly, sea shader, sky, sun shadows near the player,
  a teleport menu with 159 named places (beaches, coves, capes, peaks, landmarks).
- **Swimming and the sea**: the swell really moves the surface (calm in the shallows), azure over a shallow
  floor and deep blue offshore, foam on the shore, from a depth map of the sea floor around the player.
  There is no orthophoto under the sea — it showed the boats moored on it, drawn on the floor: the floor
  is drawn by the shader (sand, posidonia and rock where the real floor is each of those, read from a
  blurred copy of the photo) and the water over it is the game's. Deeper than 1.35 m the
  player swims (front crawl, treading water), dives with `C` and swims under water where it looks
  (breaststroke), floats up by itself and climbs out onto low quays and rocks; jumping off a quay goes under.
  Jump, fall and landing animations too: all made in code for the shared rig (`client/src/anims.ts`).
- **The ferry GB Conte**: the Delcomar ferry (ex *St Catherine*, 77 m, 142 cars) moored at the pier of
  Carloforte, its bow ramp on the quay, modelled from open photos and data (`assets/ferry/SOURCES.md`).
  It can be walked: up the ramp onto the car deck, through the stair casings to the two lounges (bar,
  rows of seats, tables), the sun deck and the bridge. Decks stacked above each other are walkable
  surfaces of their own (`client/src/decks.ts`); teleport menu: *Traghetto GB Conte*.
- **Friends and private servers**: everybody starts on the global server; at the top of the loading screen
  **Nuovo server** makes a private one with an 8-letter code to share (or an invite link, `?room=XXXX-XXXX`)
  and **Join** enters a friend's by its code. A private server is its own island (object edits, left cars
  and boats, time of day) and there anybody can change the time for everybody (`Y`, the clock, or the pause card).
  The other players are markers with their initials on the minimap and named on the big map, whose side
  panel lists who is online, how far, and *Raggiungi* to teleport to them. Emotes (`B`, or `1`–`4`: wave,
  point, sit on a bench or chair nearby or on the ground, dance), a photo button, and a peaceful mode
  (pause card: no pistol, and nobody can shoot you) round it out. Roadmap: `docs/ROADMAP.md`.
- **Shoot-out (online)**: every player has a pistol (12 rounds, `R` to reload) and 100 health; right mouse
  button aims over the shoulder (or in first person), left button fires. Head, body and legs take different
  damage; the server keeps everybody's health and checks every hit (`client/src/combat.ts`, shared with it).
  Players are born at random in one of five places (Piazza San Carlo, Piazza della Repubblica, Via Vittorio
  Emanuele, Piazza Carlo Emanuele III, the Lungomare), away from the others, at the start and 4 s after dying,
  protected for 2 s. Aim, ready, recoil, reload, hit, walking sideways and backwards while aiming, and falling
  dead are animated in code; the pistol and its sounds are made in code too (`client/src/weapon.ts`).
- **Characters**: six rigged CC0 characters by Grab3D (bather, fisherman, young man, manager,
  hiker, mechanic); the other players see the one you picked. Sources: `client/public/characters/SOURCES.md`.
- **Controller and racing wheel**: through the browser Gamepad API (`client/src/gamepad.ts`). A standard
  gamepad walks and looks with the sticks (A jump, B dive/get out, X steal/get in and out of a car as `F`
  does, Y view, RB/L3 run, LT aim, RT fire, LB reload, Back map, Start pause, R3 fly, D-pad down voice)
  and drives with the left stick and analogue LT/RT as separate pedals — holding LT at a standstill
  engages reverse, as `S` does — with A as the handbrake. A wheel — recognised from its name (Logitech
  G29/G920, Thrustmaster, Fanatec, Moza…) or its non-standard shape — steers with its main axis and
  accelerates/brakes with separate pedal axes or one combined pedal axis; button 0 is the handbrake, X
  gets out, the paddles look left and right. Steering sensitivity, stick/wheel deadzones, camera-Y and
  pedal inversion/swap, pedal calibration and vibration are in the pause card and remembered. There is no
  real force feedback in the Gamepad API: where a vibration actuator exists it buzzes gently on crashes
  and the handbrake, and it can be turned off. Browsers expose a device only after a button press on it,
  in a secure context; Safari/iOS support varies. A PS5 DualSense needs no extra app
  (no DS4Windows/DualSenseX): connect it by USB-C or Bluetooth, open the game in Chrome or Edge
  and press a button — Cross jump/handbrake, Circle dive/get out, Square car in/out, Triangle view,
  L2 aim/brake, R2 fire/throttle, L1 reload, R1/L3 run, Create map, Options pause, R3 fly,
  D-pad up autopilot, down voice. Where a browser hands the pad over unmapped (raw Sony HID order,
  e.g. Firefox over Bluetooth), `normalizePad` reorders it to the standard layout in code. D-pad up toggles the navigator autopilot.
- **Maps**: the round minimap (top left on a computer, bottom left on phones) and the big map, north up, zoomable
  (wheel, pinch, double click, + −) and draggable, with the places list beside it (`client/src/minimap.ts`,
  `client/src/bigmap.ts`). Both show the points of interest with their icons (`client/src/poi.ts`): Piazza Pegli,
  the piazza of the 4 trees (Piazza della Repubblica) and the statue of Carlo Emanuele III.
- **Navigator and autopilot** (`client/src/nav.ts`, `navigator.ts`, `nav-view.ts`): tap a point on the big map, or
  the 📍 beside a place, and a route is computed with A* over the OpenStreetMap road graph
  (`world/nav.json`, built by `pipeline/build_nav.py` from the OSM highways: 15k nodes, car/foot access,
  one-ways, street names, speeds). A glowing line with flowing chevrons on the ground, the route on both maps,
  and a panel with the next turn, distance and time left guide you there; off-road destinations snap to the
  nearest road and say so, and the route re-computes if you stray. `J` (the panel button, D-pad up, wheel
  button 12) engages the autopilot: in a car — driver only, passengers just ride — it steers and works the
  pedals through the ordinary driving controls, brakes late for bends and junctions (a braking-distance
  profile per bend, not bend speed from 50 m out) and accelerates out of them, stops at the destination on
  the handbrake, and hands back instantly on any manual input, an impact or a lasting obstacle; on foot it
  walks the line. `K` or ✕ cancels the destination. On narrow streets the parked row stands almost on the
  OSM centreline, so the route prefers wider roads for a reasonable detour, the line is smoothed down the
  middle of the carriageway, and the autopilot offsets from the line to squeeze slowly past parked cars
  (staggered rows included) instead of stopping for each one; it still waits behind people and moving
  cars, and hands back when the street is truly closed. Limits: the graph is OSM's, so a track or service
  road can be rougher than it looks, walls are not planned around, and there is no traffic to overtake.
- **Start screen** (`client/src/start.ts`): name and character are chosen and confirmed while the island loads
  behind it, and nobody enters the game without both; later visits show them with *Impostazioni* to change them.
  They cannot change during a game. With **Google sign-in** they are kept in the player's account on the game
  server and follow them to other devices (setup: `server/README.md`).

## Run it

```bash
make venv          # Python 3.10+ with uv
make world         # downloads ~500 MB of open data and builds client/public/world (~15 min, 3 GB RAM)
                   # or: make world-release, the published world (~210 MB), enough to play and to add models
make client        # npm ci
make dev           # http://localhost:5173
```

Controls: click to enter, `W A S D` move, `Shift` run, `Space` jump (up when flying or under water),
`C` down when flying, dive in the sea, `F` free fly, `M` map and places (or a click on the minimap),
`H` technical panel, `P` FPS counter on/off (on by default, remembered),
On phones the top of the HUD keeps only 💬 chat and ⚙ settings: map, fly, view, FPS, fullscreen, microphone,
emotes, the object editor, day/night and peaceful mode 🕊 all live in ⚙. The reload button appears only
when the magazine is not full, and peaceful mode hides the aim, reload and fire buttons. Health lost to
being shot comes back slowly on its own (4 hp/s after 5 s without a hit; the server keeps the number),
`O` or the symbol beside the HUD clock (🌓 shared cycle, ☀️ day, 🌙 night) sets the time of day for you only, remembered,
`J` autopilot (with a destination set on the map), `K` cancels the destination,
`[` `]` one hour back/forward,
`T` fast time. A gamepad or racing wheel works too (see above; settings in the pause card).
Beside a stopped car somebody drives, `F` (🚗 on phones) boards as a passenger — at most four people in a car, driver included — and `F` again gets out once it stops.
URL parameters for testing: `?x=&z=&y=&yaw=&pitch=&fly&hud&nointro&shadows=0&time=21.5&date=2026-07-15&speed=60`.

Checks: `make test` (pytest, vitest, tsc); the built game in a browser, as CI does:
`cd client && npx vite build && npx vite preview --port 4173 &` then `node scripts/smoke.mjs http://localhost:4173/`.
Node version: `.nvmrc`.

## Contribute

Pull requests are welcome, from anyone: see [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the
workflow and the open issues. What to build next, in priority order, is in
[docs/ROADMAP.md](docs/ROADMAP.md).

## Contribute with Claude

The repository ships an MCP server (`contrib/server.py`, enabled by `.mcp.json`) so that anyone
using Claude Code can improve the island from open photos: find Commons/Mapillary/Panoramax or own
photos around a building, correct its colours, heights and roof, model landmarks in Blender in
their real surroundings, rebuild and compare screenshots from the photo's viewpoint. Licence
rules are enforced (no Google imagery). See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

## Layout

```
pipeline/   Python data pipeline (fetch -> mosaic -> terrain -> buildings -> places -> details -> lights -> hero -> models)
contrib/    MCP server for contributors
assets/     community models;  reference/ contributors' photos
client/     Three.js + TypeScript + Vite game
docs/       plan and notes
scripts/    screenshot helper (Playwright)
```

Coordinates: UTM 32N metres; the client uses x = east, y = up, z = south, relative to
`ORIGIN` in `pipeline/common.py`. The island is ~12 km wide, so float32 is precise to about
1 mm everywhere: no floating origin is needed.

## Data and licences

| Data | Source | Licence |
| --- | --- | --- |
| DTM, DSM, building DSM 1 m (LiDAR 2008) | Regione Autonoma della Sardegna, Geoportale | regional open data, attribution |
| Orthophoto, coastal flight 2022 | Regione Autonoma della Sardegna (WMS) | regional open data, attribution (to be confirmed) |
| Sentinel-2 cloudless 2016 | EOX IT Services GmbH | CC BY 4.0 |
| Building footprints, roads, places | © OpenStreetMap contributors | ODbL |
| Fishing trawler, sailboat, speedboat 3D models (loaded at runtime) | vinish.dev | CC BY 4.0 |
| Centre-console fishing boat 3D model (loaded at runtime) | 3dassets.dev | CC0 |
| Scooter and motorcycle 3D models in the Bar Napoleone parking | 3dassets.dev | CC0 |
| Sightseeing Tour Helicopter 3D model (loaded at runtime) | mint.gg | CC0 |
| Submachine gun 3D model (`client/public/weapons/smg.gltf`) | 3dassets.dev | CC0 |
| DBGT 10k buildings | Regione Autonoma della Sardegna | regional open data, attribution |
| PPCS historic-centre survey (UMI heights, typologies, colour plan) | Comune di Carloforte | published plan documents, facts/measurements with attribution (issue #261) |
| Heritage catalogue sheets | Ministero della Cultura, Catalogo generale dei beni culturali | metadata CC BY 4.0 |
| Tabarchina baracca survey | Universita di Cagliari | measurements with attribution |

## Licence

Code: [MIT](LICENSE). Data keep the licences above; photos, textures and models contributed to
the repository are CC BY-SA 4.0 (see each source file).

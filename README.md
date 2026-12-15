# San Pietro 1:1

**The Isola di San Pietro (Carloforte, Sardinia) at 1:1 scale in the browser** — a real-time
multiplayer 3D world built from open data: LiDAR terrain, orthophotos, OpenStreetMap and every
building footprint on the island. Walk the lungomare, drive to Capo Sandalo, fly the helicopter
over the salt pans, race your friends, or just sit in Piazza Pegli and talk to Lisanna.

**▶ Play it: https://andreaacanfora.github.io/sanpietro/**
Desktop (WASD + mouse), phone (landscape, joystick + drag; on iPhone add it to the Home screen
for full screen), gamepad and racing wheel supported. The first load downloads about 30–60 MB
around the start point; the rest of the island streams in while you move.

![Carloforte from above](docs/img/centro-alto.svg)

| **Missions — a zombie on the lungomare** | **Salt pans and their canal** |
| --- | --- |
| ![zombie mission](docs/img/zombie-lungomare.svg) | ![salt pans](docs/img/saline-canale.svg) |
| **Helicopter cockpit, first person** | **Lisanna, one of the NPC companions** |
| ![cockpit](docs/img/cabina-elicottero.svg) | ![NPC](docs/img/npc-lisanna.svg) |
| **Object editor (Minecraft-style inventory)** | **Pause menu** |
| ![editor](docs/img/editor.svg) | ![menu](docs/img/menu.svg) |

## What you can do

- **Explore a real island.** The whole 50.9 km² from the regional LiDAR 2008 DTM at 1 m,
  streamed in tiles around you, with the 2022 coastal orthophoto on the ground, 4,642 buildings
  (OpenStreetMap + regional DBGT, heights from the LiDAR DSM, roof colours read from the photo),
  475 km of dry-stone walls, ~214k trees and shrubs, 1,095 moored boats and 159 named places to
  teleport to. Hand-modelled landmarks and hero areas (Piazza della Repubblica, Piazza Pegli,
  Bar Napoleone and Partenope, the elementary school, the ferry *GB Conte* you can walk through)
  sit on top of the generated world.
- **Drive, ride, sail, fly.** Cars (steal one, carry up to three passengers), scooters,
  motorbikes, bicycles, boats, a SUP and a helicopter with a first-person cockpit, shared and
  persistent: leave it somewhere and the next player finds it there. A navigator computes routes
  over the real OpenStreetMap road graph and an autopilot can drive or walk you there.
- **Damage that shows.** Shoot a car or crash it hard and the bodywork really bends where it was
  hit; then it smokes, catches fire, and explodes — occupants die, bystanders take blast damage,
  the wreck stays. Windows break panel by panel (a bullet through the windshield leaves its hole
  and spiderweb). Run a person over and they are thrown, fall and get up — or don't — depending
  on the impact speed.
- **Races and missions.** Checkpoint races from Paolino at the ferry (solo, ghost, or group
  races with a shared start), and a first flight mission: an NPC companion teaches you to fly
  through rings in the sky over the statue, Piazza Pegli, the walls and the lungomare.
- **NPC companions driven by Muse.** Lisanna, Valeria, Elena and Sara walk, drive, ride and
  answer in chat. Predefined questions get instant in-game answers; off-script ones are answered
  by a Muse connected through an MCP server (`scripts/lisanna_mcp.mjs`) — the NPC takes a few
  seconds ("mmm fammi pensare") and replies in character, and can be commanded to go places,
  drive, follow you or shoot, with every action validated by the game server.
- **Play together.** Everybody starts on the global server; **Nuovo server** creates a private
  island with an 8-letter code (or invite link) where your group sets the time of day. Chat with
  history and speech bubbles over heads, voice chat, emotes, a photo button, minimap and big map
  with everybody on them. Optional Google sign-in keeps your name and character across devices.
- **Shoot-out, or peaceful mode.** A pistol, 100 health, head/body/leg damage, server-checked
  hits — or switch on peaceful mode and nobody can shoot you (and you can't shoot). The same
  protection covers explosions and being run over.
- **Edit the island.** A Minecraft-style object editor: inventory with previews, sections and
  search (81 objects — chairs, tables, benches, plants, lamps, signs…), duplicate with
  Ctrl/Cmd+D, move/rotate/remove what is already there, including generated bushes. Edits are
  shared with every player and persist on the server.
- **Day and night.** The real sun for Carloforte at the current time in Rome (or `?time=`),
  dawn/sunset/night skies, stars, moonlight, lit windows, 2,338 street lamps, and the flashing
  light on Capo Sandalo. Place-tinted water: murkier in the two ports, milky pink over the salt
  pans, azure over shallow sand and deep blue offshore; swim, dive and climb out on the quays.

## Controls (desktop)

Click to enter. `W A S D` move, mouse look, `Shift` run, `Space` jump, `F` free fly / get in and
out of vehicles, `M` map and places, `Enter` chat, `Esc` pause menu (Partita · Gara · Comandi ·
Controller e volante · Grafica · Server e amici), `J` autopilot, `K` cancel destination,
`E` object editor, `B` emotes, `Y`/`O` time of day. In a car: `W/S` pedals, `A/D` steer, `Space`
handbrake, `R` back to the last race checkpoint. The full list, gamepad and racing-wheel
mappings and calibration live in the pause menu. On phones everything is touch: joystick, drag
to look, and the ⚙ menu for map, fly, editor, day/night and peaceful mode.

## How it works

```
pipeline/   Python data pipeline: open data -> terrain, buildings, places, details, hero areas, models
assets/     community 3D models (Blender/Python sources) and the placeable object library
client/     the game: Three.js + TypeScript + Vite, streamed world, physics and animation in code
server/     Cloudflare Worker + Durable Object (SQLite): shared edits, players, chat, combat, NPC inbox
contrib/    MCP server so contributors (and Claude Code) can improve the island from open photos
docs/       contributing guide, roadmap, plan
scripts/    screenshot/smoke helpers (Playwright), NPC MCP bridge
```

Coordinates are UTM 32N metres; the client uses x = east, y = up, z = south relative to
`ORIGIN` in `pipeline/common.py`. The island is ~12 km wide, so float32 stays precise to about
1 mm everywhere — no floating origin needed. Game rules that must not be cheated (combat, car
damage, run-overs, edits) live in shared TypeScript modules the server imports too, so client
and server validate with the same code.

## Run it locally

```bash
make venv          # Python 3.10+ with uv
make world         # downloads ~500 MB of open data and builds client/public/world (~15 min, 3 GB RAM)
                   # or: make world-release, the published world (~210 MB), enough to play and add models
make client        # npm ci
make dev           # http://localhost:5173
```

Checks: `make test` (pytest, vitest, tsc); the built game in a browser, as CI does:
`cd client && npx vite build && npx vite preview --port 4173 &` then
`node scripts/smoke.mjs http://localhost:4173/`. Node version: `.nvmrc`.
The multiplayer server is a Cloudflare Worker: see [server/README.md](server/README.md)
(`npx wrangler dev` locally; without it the game still runs, edits stay on the device).

## Contribute

Pull requests are welcome, from anyone: see [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the
workflow and [docs/ROADMAP.md](docs/ROADMAP.md) for what to build next, in priority order.
The repository also ships an MCP server (`contrib/server.py`, enabled by `.mcp.json`) so anyone
using Claude Code can improve the island from open photos: find Commons/Mapillary/Panoramax
photos around a building, correct its colours, heights and roof, model landmarks in Blender in
their real surroundings, rebuild and compare screenshots from the photo's viewpoint. Licence
rules are enforced (no Google imagery).

## Data and licences

| Data | Source | Licence |
| --- | --- | --- |
| DTM, DSM, building DSM 1 m (LiDAR 2008) | Regione Autonoma della Sardegna, Geoportale | regional open data, attribution |
| Orthophoto, coastal flight 2022 | Regione Autonoma della Sardegna (WMS) | regional open data, attribution (to be confirmed) |
| Sentinel-2 cloudless 2016 | EOX IT Services GmbH | CC BY 4.0 |
| Building footprints, roads, places | © OpenStreetMap contributors | ODbL |
| DBGT 10k buildings, walls | Regione Autonoma della Sardegna | regional open data, attribution |
| Characters (6 rigged CC0) | Grab3D | CC0 (see `client/public/characters/SOURCES.md`) |
| Ferry GB Conte model | modelled from open photos/data | see `assets/ferry/SOURCES.md` |
| Fishing trawler, sailboat, speedboat 3D models (runtime) | vinish.dev | CC BY 4.0 |
| Centre-console boat, scooter, motorcycle, submachine gun 3D models | 3dassets.dev | CC0 |
| Sightseeing tour helicopter 3D model (runtime) | mint.gg | CC0 |

## Licence

Code: [MIT](LICENSE). Data keep the licences above; photos, textures and models contributed to
the repository are CC BY-SA 4.0 (see each source file).

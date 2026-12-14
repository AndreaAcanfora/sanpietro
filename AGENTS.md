# San Pietro 1:1: instructions for coding agents

Read by every coding agent working in this repository (Muse Code, Codex, Cursor and others read `AGENTS.md`; Claude
Code reads `CLAUDE.md`, which imports this file). Humans: the same rules are in `docs/CONTRIBUTING.md`.

The project is a browser game that recreates Isola di San Pietro (Carloforte, Sardinia) at 1:1 from open data.
`pipeline/` (Python) builds the world into `client/public/world/`; `client/` is the game (Three.js, TypeScript,
Vite); `server/` is the shared multiplayer server (Cloudflare Durable Object); `assets/` holds models and the
asset library; `contrib/server.py` is an MCP server with tools for contributors.

## Skills: use them

Step-by-step guides for the common jobs are in `.claude/skills/<name>/SKILL.md` (Muse Code and Claude Code both
load them). Before starting one of these jobs, read its skill and follow it:

| Job | Skill |
| --- | --- |
| Fix a generated building (colours, heights, roof, windows) from photos | `fix-building` |
| Add or change a placed model (`assets/models/`), a house from photos, an interior | `add-model` |
| Add street furniture to the asset library (`assets/src/library.py`) | `add-library-asset` |
| Change a detailed area: trees, props, paving (`pipeline/heroes/`) | `hero-area` |
| Change the game or the server (TypeScript) | `game-code` |
| Look at the result in the game: screenshots, heights, positions | `check-in-game` |
| Finish: tests, attributions, pull request | `prepare-pr` |

## Rules that always apply

- **Only open sources.** Wikimedia Commons, Mapillary, Panoramax, the contributor's own photos and videos, an
  on-site survey, the open datasets of the pipeline (OSM, regional DBGT, LiDAR, the 2022 orthophoto in
  `client/public/world/ortho/`). **Never Google Maps / Street View / Earth, Apple Maps, Bing or Yandex**, not even
  to check something: their terms forbid deriving models. Cite every source in the file you change (`sources`).
- **Never hand-edit generated files.** `client/public/world/` is built by the pipeline (and ignored by git). If a
  file is written by a script (a hero area by `pipeline/heroes/src/<id>.py`, a model by `assets/src/<name>.py`, the
  library by `assets/src/library.py`), change the script and run it: a hand edit is overwritten at the next build.
- **No secrets in the repository**: tokens come from the environment or `~/.config/sanpietro/`.
- **People's privacy**: no recognisable faces or number plates in photos or textures.
- **Work on a branch from the current `main`, through a pull request.** Never push to `main`, never force-push,
  never merge your own pull request with a check that is not green. One topic per pull request.

## Before you change code

- Start from an up-to-date `main`: `git fetch origin && git switch -c <topic> origin/main`. Before pushing, bring
  in the new `main` (`git merge origin/main` or rebase) and resolve conflicts by keeping both sides' intent.
  **Never copy a whole file over from an older checkout or another branch**: `client/src/main.ts` wires many
  features, and that is how features got lost (#115, #177, #188 had to restore them).
- Read the code you are changing and the tests next to it; follow the existing style (comments explain why, in
  full sentences; names in English).
- Change only what the task needs. Do not reformat, rename or "tidy" unrelated code.

## Conventions

- Coordinates: local metres, UTM 32N relative to `ORIGIN` in `pipeline/common.py`; **x = east, y = up, z = south,
  so north is -z**. Yaw in radians: **0 faces north (-z)**, the forward direction is `(-sin yaw, -cos yaw)`, so
  `yaw = -π/2` faces east and `π/2` faces west.
- Building ids: `osmw<id>` / `osmr<id>` (OpenStreetMap) or `EDIFC_<n>` (regional DBGT); split parts `<id>#k~n`.
- Models: metres, y up, origin on the ground. **`trimesh.creation.cylinder` stands on the z axis**: for anything
  upright (poles, stems, legs, bollards) use an upright helper (`ycyl` in `assets/src/archiotto.py` and
  `assets/src/porcile.py`; `lathe`, `tube`, `disc` in `assets/src/library.py`), or rotate it yourself.
- A lamp glass that glows at night uses a material named `lamp_light`.
- Files the game reads at runtime are fetched from `client/public/` (`BASE` in `client/src/world.ts`).

## Mistakes that already happened (do not repeat them)

1. **Poles, stems and bollards lying flat** (#105): trimesh cylinders built as if they stood on y. Look at every
   new model from the side in the game before saying it is done.
2. **Fields the validators do not know** (#67, #68): a building override or a `model.json` accepts only the fields
   in `BUILDING_FIELDS` / `MODEL_FIELDS` (`pipeline/overrides.py`). Run `.venv/bin/python scripts/check_contribution.py`.
3. **A model generated from code that never got published**: a generator in `assets/src/` must be called from
   `build_generated_models()` in `pipeline/overrides.py`, and its output follows `.gitignore` (some generated GLBs
   are committed, some are not: check before adding one).
4. **The old building still showing through a new model**: `replaces` hides whole generated buildings, `carve`
   cuts a house out of a block at the next world build, and `hide` hides the old geometry in the client until then.
5. **An interior whose floor you do not stand on**: the walker stood on the street terrain hidden under the room,
   0.3-0.9 m above the floor (#199). An interior needs its floor as walkable `deck`/`floor` collide shapes, and the
   client must not let the terrain show through (`Terrain.setRoom` in `client/src/terrain.ts`). Check the eye
   height (1.7 m above the floor) in the game.
6. **A door standing behind its wall**: openings must be cut into the wall, and the door set into the opening.
7. **Over budget**: a model at most 150,000 triangles, 64 materials, textures up to 2048 px, 6 MB; a library asset
   20,000 triangles, 16 materials, 1024 px, 1.5 MB (`pipeline/tests/test_model_budgets.py`). Merge materials.
8. **"Done" without looking**: every visual change needs a screenshot in the game from the same viewpoint before
   and after (skill `check-in-game`), and numbers you can measure (heights, positions) measured, not guessed.
9. **Merged with a red check** (#67): wait until every check of the pull request is green.
10. **Committing models you did not change**: `pipeline/build_models.py` and `check_contribution` regenerate the
    models built from code, and a few committed ones come out slightly different on another machine (fonts,
    versions): `assets/models/cineteatro_cavallera/`, `assets/models/via_porcile_arredi/`,
    `assets/models/via_solferino_palazzo_rosa/`. If you did not change their source, restore them
    (`git checkout -- <path>`) before committing. Look at `git status` before every commit and commit only your
    files.

## Tests

- `make test`: pytest (`pipeline/tests`) + vitest (`client/test`, `client/src/*.test.ts`) + `tsc`, the same as CI.
- `.venv/bin/python scripts/check_contribution.py`: validates the building overrides, the road and parking
  corrections, the models and the own photos, and lists the attributions to paste in the pull request (the MCP tool
  `check_contribution` does the same).
- The CI also builds the game and starts it in a browser (`scripts/smoke.mjs`).
- A bug fixed in logic that can be tested gets a test.

## Agent setup

- **Claude Code** asks once to enable the project's MCP server (`.mcp.json`).
- **Muse Code** loads this file and the skills only in a **trusted** workspace (it asks on the first run; or start
  it with `--trust-workspace`), and it does not read `.mcp.json`: add the `sanpietro` server to
  `~/.config/muse/settings.json` as shown in `docs/CONTRIBUTING.md` ("Working with an AI agent").
- Without the MCP server everything still works by hand: the skills say which files to edit and which commands
  to run.

- **Update notes**: for every player-visible change, update `client/whatsnew.json` (short Italian notes); they are published in `version.json` and shown in the update banner.

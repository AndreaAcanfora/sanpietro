---
name: game-code
description: Change the game (client/, TypeScript + Three.js + Vite) or the shared multiplayer server (server/, Cloudflare Durable Object) - a feature, a bug fix, controls, HUD, cars, boats, NPCs, rendering, networking - with the tests, the wiring in main.ts and the checks this project expects. Use for any code change outside the data pipeline.
---

# Change the game or the server

## Where things are

- `client/src/main.ts` builds the game and wires every feature together (renderer, terrain, buildings, models,
  player, cars, boats, NPCs, multiplayer, HUD). Many features meet there: merge the current `main` before you
  push, and never replace the file with an older copy (#115, #177 and #188 had to bring lost features back).
- One module per feature next to it (`car/`, `boat.ts`, `npc.ts`, `editor.ts`, `sync.ts`, `terrain.ts`...); find
  the module that already does something close and extend it rather than adding a parallel one.
- `window.__game` (end of `main.ts`) exposes the main objects for tests and screenshots; add what a check needs.
- `client/test/*.test.ts` and `client/src/*.test.ts`: vitest, run in Node without a browser (no DOM, no WebGL);
  keep logic in plain functions or classes that a test can call, and stub the little DOM a class needs (see
  `client/test/boatsave.test.ts`).
- `server/src/index.ts`: the server, documented message by message at the top of the file. Code shared with the
  game lives in `client/src/` and is imported by the server (`car/steal.ts`, `boatsave.ts`, `posewire.ts`).

## Rules

- Players' text in the game is Italian (buttons, HUD, messages); code, comments, commits and pull requests are in
  English.
- It must work on phones: touch controls (`touch.ts`), the `quality.ts` tiers, the `lite` path for coarse
  pointers. Try `?touch` and `?quality=low`.
- Coordinates and yaw as in AGENTS.md (x east, z south, yaw 0 = north, forward `(-sin yaw, -cos yaw)`).
- Nothing per frame that allocates or does work proportional to the whole island; keep heavy work in workers or
  done once (look at how `models.ts`, `instances.ts` and `texload.ts` do it).
- The server never trusts a message: check every field (a `clean*` function shared with the game), rate-limit per
  connection and per address, cap what it stores. New messages are documented in the header comment of
  `server/src/index.ts`, and tested in `server/test/smoke.mjs`.
- **Never deploy the server**: `wrangler deploy` is the maintainer's, after the merge. Say in the pull request that
  it needs a deploy.
- Graphics and performance: measure (`?stats`, `scripts/scene_stats.mjs`) before and after, do not assume.

## Check

1. `cd client && npx tsc --noEmit && npx vitest run` (or `make test`). A fixed bug gets a test that failed before.
2. Server changes: `cd server && npx tsc --noEmit`; put `ADMIN_TOKEN=test-token-123` in `server/.dev.vars` (ignored
   by git; the test's default token), start `npx wrangler dev --port 8788 --persist-to <an empty directory>` (a
   fresh state each run) and run `node test/smoke.mjs`: every line `PASS`.
3. `cd client && npx vite build` must succeed; the CI also starts the built game in a browser
   (`scripts/smoke.mjs`).
4. Look at it in the game, on desktop and with `?touch` (skill `check-in-game`); for multiplayer, two pages on the
   same local server.
5. Skill `prepare-pr`.

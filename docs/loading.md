# Initial load (#308)

The game is entered with only the spawn's surroundings loaded; the rest
streams in behind the player.

## Profile (before)

Measured on the published world data (file sizes, spawn points in
`client/src/combat.ts`). Before #308, entering waited for **all** of:

- every index, one after another (`world.json`, `places.json`,
  `buildings.json`, then `details.json`, `hero.json`, `models.json`, the
  lamps), and inside `Terrain.init()` six more files in sequence;
- building chunks whose centre was within 1700 m, hero areas within 420 m
  and community models within 450 m of the spawn;
- the HD character on desktop (several MB).

Building chunks + models alone, awaited before entry:

| Spawn | Before | After |
| --- | ---: | ---: |
| Piazza San Carlo | 18.3 MB | 8.4 MB |
| Piazza della Repubblica | 18.3 MB | 8.8 MB |
| Piazza Pegli | 18.3 MB | 2.3 MB |
| Piazza Carlo Emanuele III | 18.3 MB | 6.1 MB |
| Lungomare | 17.5 MB | 1.5 MB |

(Hero-area library assets and terrain tiles come on top of both columns;
the character is now the light model at entry, HD swapping in behind.)

## How it works now

- All indexes are fetched in parallel; `Terrain.init()` asks for its six
  files at once.
- Entry waits only for the spawn's building chunk (centre within 750 m),
  hero areas within 170 m, models within 100 m, and the light character.
  Colliders for everything are registered from the indexes before entry,
  so nothing invisible can be walked through while it arrives.
- The rest goes through `StreamQueue` (`client/src/stream.ts`): nearest and
  most-in-view first (`streamScore`), capped concurrency (2 building
  chunks, 2 hero areas, 3 models, 4 terrain tiles), a per-pump start
  budget, queued work cancelled when the player moves away, failures
  retried with backoff. The frame loop restates priorities four times a
  second, so turning or flying reorders what arrives next.
- A discreet pill (bottom left) shows how much of the surroundings is
  still arriving; it disappears when the queues drain.
- Cache: fingerprinted files + the service worker (`version.ts`,
  `public/sw.js`) already keep unchanged files between visits, so a
  returning player downloads only what changed; the smaller entry set
  makes even a cold first visit enter sooner.

Budget: keep the awaited-at-entry set under ~9 MB of chunks+models at
every spawn; if a new heavy model lands near a spawn, it streams in
behind instead of raising the entry wait.

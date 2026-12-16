# Object editor: what can be edited, and what cannot (#310)

Audit of every source of objects in the world, December 2026. The editor
(`client/src/editor.ts`) works on registered items with a stable key; every
change is an op in the shared edits (`client/src/edits.ts`), so move / rotate /
duplicate / delete / undo / redo persist locally and sync in multiplayer for
every category below unless noted.

| Source | Examples | Before #310 | Now |
|---|---|---|---|
| Placed by players (`new:`) | inventory objects, duplicates | editable | editable |
| Hero library props (`<hero>:p<i>`, instanced) | benches, bollards, lamps of the detailed areas | editable (proxy) | editable, thin-object pick tolerance |
| Hero hanging/wall lamps | cable lamps, wall brackets | editable | editable |
| Hero chains (`<hero>:chain<i>`) | chain between two bollards | **not registered, fixed collider** | editable segment, editor segment collider |
| Hero detailed trees (`<hero>:tree<i>`) | ficus/palms of the heroes | **not registered, fixed trunk collider** | editable, trunk collider follows |
| Hero ring benches (`<hero>:ring<i>`) | Piazza della Repubblica | **not registered, fixed collider** | editable; player ring-seat checks it is still there |
| Hero flower beds (`<hero>:bed<i>`) | elliptical beds | **not registered, fixed kerb collider** | editable, kerb collider follows |
| Hero retaining walls / cables | porphyry walls, street cables | silent non-reaction | **fixed on purpose**: red highlight + reason in the panel |
| Model furniture (`m:<slug>:<key>`, `edit__` nodes) | Bar Sud, Partenope dehors | editable | editable |
| Bar Napoleone dehors | 36 chairs, 12 tables, umbrellas, planters, banners, cabinets, bench, bollards + chain spans | **merged into the palazzo, fixed collide boxes** | 100 `edit__` objects; model collide boxes removed, editor colliders follow |
| Fountain cafe furniture | rattan chairs/tables/umbrellas | **merged, fixed umbrella boxes** | 36 `edit__` objects |
| Via Porcile/Solferino furniture | blue chair, pot, signboard, hanging sign, signs, bollards | **merged, fixed collide boxes** | `edit__` objects (stair/awning stay structural) |
| Island street lamps (`lamp:<x>,<z>`, instanced) | generated lamps | editable | editable |
| Generated trees/shrubs (`tree:<chunk>:<i>`, instanced) | LiDAR trees, floating bushes | delete only | move/rotate/delete; trunk collider follows; not duplicable (no library copy) |
| Generated buildings, walls/fences chunks, terrain, paving, decks | the island itself | silent | structural: not editor objects (world pipeline); hero walls/cables explain themselves in the panel |
| Vehicles, boats, helicopter, NPCs, mission objects | cars, gozzi, companions, rings | — | gameplay objects with their own systems, not editor furniture |
| Interior furniture | Caprera interior | — | interiors are entered, not edited from the street editor |

Rules that keep this true:

- New furnishings in a generated model are built inside
  `with B.editable(key, asset, x, y, z)` (`assets/src/houses.py`), never merged,
  and get **no** fixed collide box in `model.json` — the editor's collider
  follows the object and disappears with it.
- New hero props that are not library assets register `userData.edit`
  (editable) or `userData.fixed = {key, asset, reason}` (structural, with the
  reason shown to the player) in `client/src/hero.ts`.
- NPC bar seats are fixed coordinates: `Editor.objectIntactAt` vetoes a venue
  whose table/chairs were removed or moved, and a seated companion stands up
  if the chair goes (`seatAvailable` in `musenpc.ts`, wired in `main.ts`).

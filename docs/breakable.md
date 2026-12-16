# Breakable street furniture (#342)

Road signs, the black lamp posts of the outer roads and small trees fall
naturally when a car hits them. The car slows in proportion to what it hit
and may skid a little, but never stops dead and never passes through
untouched. Below a threshold the object only bends and oscillates back.

Rules in `client/src/breakable.ts` (pure, shared with the server), world side
in `client/src/breakables.ts`.

## What falls

- **Road signs**: every `sign_*` library asset (hero props, model furniture,
  editor-placed), not the Cipollina shop sign.
- **Lamp posts**: the island's generated black poles (`lampione`, not wall
  lanterns) and the library lamp posts (lungomare swan/double, piazza four,
  quay lantern, double bell, three lanterns), not wall brackets or hanging
  lamps. A fallen lamp's head goes dark and it leaves the warm-light pool;
  sparks fly at the hit.
- **Small trees**: generated trees 3–6.5 m tall and hero/model trees up to
  6.5 m (olives, ficus). Big pines, palms and shrubs do not fall (shrubs were
  never solid).

Everything stays instanced/merged until hit; only the hit object becomes
dynamic (its tilt is written to its instance matrix or editor proxy). Its
standing collider is removed at once, so the car passes; a low segment
collider lies where it fell (top ~0.3 m, tree trunk ~0.38 m): a walker steps
over or jumps it, a car bumps over it, no invisible wall remains.

## Thresholds and slowing (measured)

The threshold is the speed **into** the object (component towards it), so a
fast glancing scrape bends it while a slower head-on hit fells it.

| kind | falls at | speed after, from 36 km/h | from 72 km/h | just over threshold |
|---|---|---|---|---|
| sign | 2.5 m/s (9 km/h) | 10 → 9.7 m/s | 20 → 19.8 | 2.5 → 1.13 |
| small tree | 4.0 m/s (14 km/h) | 10 → 9.06 | 20 → 19.54 | 4.0 → 1.6 |
| black lamp | 6.0 m/s (22 km/h) | 10 → 7.87 | 20 → 19.03 | 6.0 → 2.1 |

Slowing is an energy loss, `v' = sqrt(v² − absorb)` (absorb 6 / 18 / 38),
floored at a share of the speed (45 % / 40 % / 35 %) so the car always
passes. Damage handed to the existing crash-damage system is a share of the
hit speed (0.4 / 0.6 / 0.85), denting the zone that hit. An off-centre hit
adds a contained yaw kick (at most ~0.16 rad/s for a lamp corner at speed):
the car slews away from that corner and the object falls a little sideways,
towards the side that was hit.

## The fall

A rod pivoting at its base under gravity: the sign snaps down in ~0.8 s, a
small tree in ~1.0 s, the heavy lamp in ~1.4 s (more inertia), each with a
small bounce and settle at its rest angle, adjusted for its height. Impact
and landing sounds are positional (strict 50 m, #314): metal clang and ring
for sign/lamp (sparks and glass for the lamp), crack and rustling leaves for
a tree, a dull thud on landing. Particles: sparks, leaves, dust.

It applies to the player's car and to companion NPCs driving (they slow,
slew and dent the same way, #324 damage), and to editor-placed signs/lamps
of the same categories. Scooters/motorcycles do not knock things over.

## Sharing and restore

A fall is shared state: the server keeps it (`kv 'fallen'`, at most 200, the
oldest restored), stamps the time, and tells everybody; a late joiner finds
it already down, in the same place and direction. After **10 minutes** with
**nobody within 120 m**, any client puts it back and the server broadcasts
the restore (accepted only once it has lain there 10 minutes), so the world
does not stay bare for ever and nothing reappears in front of anybody. If the
editor moves or removes a fallen object, it stops being fallen.

Note: the server half needs the usual `wrangler deploy` by the maintainer;
until then falls are local to each client (the client already speaks the
protocol and ignores the silence).

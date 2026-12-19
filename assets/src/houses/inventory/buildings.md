# Inventory of buildings and objects in the survey

Three datasets in `reference/to-generate-3d-models/`, one id space (an object seen in more than one dataset keeps
one id). Photos, positions and headings of every image are in `photos.csv`. Positions are local metres
(x east, z south of the world origin); "±" is along the street.

Status: **done** = model in `assets/models/`; **planned** = photos sufficient, not built yet;
**partial data** = photos too oblique or too few for a faithful front, needs more survey.

Confidence of a done model, per part: *high* = measured (LiDAR, frontal photo), *medium* = measured with an
error that shows (GPS along the street, a roof only seen from above), *low* = assumed (unphotographed walls).

## Done in this round

| Id | What | Photos | Position | Model | Confidence |
| --- | --- | --- | --- | --- | --- |
| POR-054 | Via Porcile 54, green house, 2 floors, door and 3 windows on the street | 4253-4256 (4255 texture) | footprint 3332.4-3336.4 × −710 … −702 | `assets/models/via_porcile_54` (148 triangles, 1 texture 440×803 px) | position medium (±1.5 m, GPS and compass on the LiDAR front line z −710); height high (LiDAR 7.3 m, matches 2 floors and parapet); front high (frontal photo, 14 mm, rectified); sides, back low (plaster colour); roof medium (flat with parapet, as the photo's skyline and the orthophoto) |
| HAR-AIUOLA | Oval flower bed at the harbour end of Via Garibaldi, **finished state** | 4316 | centre 3408.0, −658.5; 9.2 × 14.4 m, long axis 11° east of north | `assets/models/aiuola_porto` (1080 triangles) | outline and position medium (2022 orthophoto, the trees of the hero area inside it); wall height, thickness, stone and cap **assumed** (see below) |
| GAR-PAL1 | Via Garibaldi 28-30, pink palazzo, 3 floors, 3 doors, 3 balconies, bands | 4290 (texture), 4291 | footprint 3340.0-3352.5 × −681.6 … −670.1 | `assets/models/via_garibaldi_28` (1552 triangles, texture 968×891) | limits along the street high (LiDAR roof steps); height high (LiDAR 8.5 m eave, 9.9 m ridge); front high (frontal photo, rectified; the parked car in front replaced by the wall band above it); depth, sides, back low; gabled roof medium (LiDAR) |
| GAR-MUN | Mun Giardin bar, 3 floors | 4292 (texture) | footprint 3352.5-3357.7 × −681.4 … −669.9 | `assets/models/via_garibaldi_mun_giardin` (698 triangles, texture 572×880) | as GAR-PAL1; the bar's sign is part of the photo texture |
| GAR-BLUE | Via Garibaldi 38, blue house, 2 floors | 4283 (texture) | footprint 3329.9-3333.4 × −681.5 … −677.5 | `assets/models/via_garibaldi_38` (152 triangles, texture 385×715) | limits and height high (LiDAR 6.6 m); front high; the parked car's part of the ground floor replaced by the band above it (medium); back low |
| GAR-WB2 | Via Garibaldi 47, white house with blue doors, set-back top floor | 4287 (texture) | footprint 3337.3-3341.8 × −686.8 … −697; top floor from −688.3 | `assets/models/via_garibaldi_47` (1058 triangles, texture 495×891) and `via_garibaldi_47_top` (58 triangles, plaster) | front up to the top-floor balcony high (8.1 m, LiDAR and photo); set-back top floor medium (LiDAR 11.6 m, set-back 1.5 m estimated from the photo); back low |
| GAR-BANK | Yellow bank palazzo at the corner of the harbour, 4 floors | 4308 (texture), 4306, 4307 | footprint 3401.0-3415.8 × −685.0 … −701.0 | `assets/models/via_garibaldi_palazzo_banca` (736 triangles, texture 1628×1650) | front line high (LiDAR −685.0, the DBGT outline is 1.2 m off); height high (LiDAR 15.8 / 17.6 m); the photographed half of the front (3 axes, the bank's entrance) high; the other half **assumed symmetric** (`mirror`, see below); the bank's sign blurred |
| ARC-ARCH | The Archiotto: the arch over the stepped lane and the upper flight (7 steps, landing, 31 steps, terrace on the left) | 4236, 4237, 4238, 4246 | arch centre 3325.1, −727.6, lane axis bearing 341° | `assets/models/archiotto_arco_scalinata` (1856 triangles) | arch shape high (measured on 4236 against door no. 18: span 2.8 m, springing 2.6 m, crest 4.85 m); position medium (DBGT pedestrian area AC_PED_3448 between the two corners, ±0.5 m); step count high (counted), riser heights from the LiDAR DTM rise (medium); walkable floors |
| ARC-STEPS | Lower flight from Via Porcile: 9 steps between iron railings, landing, 3 low steps | 4239, 4245, 4246 | foot 3324.5, −714.2, bearing 5° | `assets/models/archiotto_scalinata_bassa` (1164 triangles) | as ARC-ARCH; railings as photographed (medium) |
| ARC-H2 | House at the Archiotto, civic 12-14, 3 floors, 4 balconies | 4239 (texture) | footprint 3318.6-3322.9 × −722.9 … −716.1, front facing east on the lane | `assets/models/archiotto_12_14` (1972 triangles, texture 748×990) | front high (frontal photo); height high (LiDAR 9 m); position along the lane medium (**moved** 8 m south of the first estimate: now between the striped corner palazzo and no. 16, whose 4.4 m front ends at the arch); top balconies 0.45 m apart in height in the rectification (lens distortion at 14 mm, left as photographed) |
| ARC-H1 | House at the Archiotto, civic 16-18, peach, 2 floors and a balcony, the arch springs from its corner | 4238 (texture), 4236 | footprint 3315.0-3323.3 × −727.3 … −722.9 | `assets/models/archiotto_16_18` (620 triangles, texture 484×880) | front high (frontal photo, 4.4 m from the door sizes, 8.0 m to the parapet, LiDAR 7.7-8 m); position high (the arch); back low |
| ARC-ENO | Palazzo of the Enosim shop (civic 2), 4 floors, two balconies with red slabs, red dentil frieze | 4236 (ground floor), 4246 (upper floors), 4242 | south front from 3326.85, −728.2 at bearing 69°, 6 m | `assets/models/archiotto_enosim` (1140 triangles, texture 660×1375) | front **pieced from two photos** (`parts`): ground floor high (4236), first 3 m of the upper floors high (4246), the rest of the front (3 m) plaster with the same bands (low); height high (LiDAR 12.5 m) |
| ARC-H3 | Grey-green corner house at the top of the lower flight: the face on the steps (door 19), the 3 m cut corner with the white double door | 4240 (texture), 4245, 4246 | footprint 3327.0-3335.3 × −727.2 … −714.5 | `assets/models/archiotto_casa_verde` (869 triangles, textures 827×1040 and 330×715) | the corner and the upper 3 m of the face on the steps high (4240); the dark grey base along the steps medium (4245, 4246, plain colour); the north face on Vico II Eleonora d'Arborea plaster (low, 4243 too oblique for now) |
| POR-S1 | Striped corner palazzo, Via Porcile and the foot of the steps, 4 floors | 4247 (texture), 4246, 4248 | footprint 3315.9-3322.2 × −722.9 … −714.0 | `assets/models/archiotto_palazzo_strisce` (98 triangles, textures 671×561 and 169×561) | ground floor and the striped first floor high (4247, 24 mm, rectified), upper floors plaster (low); height high (LiDAR 13.5 m); the parked scooter (plate) and the sign pole covered with the wall beside them (`mask`) |
| ARC-FURN | Chairs, fountain, planters, potted yuccas and cacti, bench and table on Vico II Eleonora d'Arborea, 2 wall lanterns, the Enosim tiled step, no-parking and itinerary signs | 4236, 4237, 4239, 4241-4243, 4247 | around 3325, −722 | `assets/models/archiotto_arredi` (12984 triangles) | **low to medium**: positions from the photos against the fronts (about ±0.5 m), sizes estimated; chairs and pots move, the residents' furniture may change |
| ARC-FLAGS | Strings of flags across Vico II Eleonora d'Arborea | 4241, 4244 | from 3330, −726 to 3342, −734 | `assets/models/archiotto_bandierine` (896 triangles) | **low**: a decoration, may be taken down |
| POR-LAV | Via Porcile 45, lavender house: garage, red door, wrought-iron balcony, festoon frieze | 4250 (texture), 4249 | footprint 3307.1-3311.7 × −714.1 … −722 | `assets/models/via_porcile_45` (658 triangles) | front high (frontal photo, rectified); width medium (LiDAR roof steps ±0.3 m); height high (8.7 m, LiDAR 8.2-8.5); the parked car and its plate replaced by the garage door above it |
| POR-S2 | Via Porcile 43, yellow house with the masonry external stair: gate, landing, door, tiles, bell, landing window, awning, balcony | 4249 (texture), 4248, 4247, the contributor's video (December 2026: gate, tiles, door, window) | 3311.7-3315.9 × −714 … −722 | `assets/models/via_porcile_43` (144 triangles) and `via_porcile_43_dettagli` (10461 triangles) | front high (4249 rectified as a true perspective from the camera found on its vanishing points; the balcony, awning and rods painted out and modelled, their places triangulated with 4248); height high (10.6 m, LiDAR 10.4); the stair walkable: landing at 7.52 m, 7 risers of 0.25 m behind the parapet (as seen through the gate in the video), the parapet's street face from 4249; door, transom, sidelight, tiles and landing window from the video frames (the surname on the "43" tile blurred); the scooter parked in the street and the bicycle on the landing left out |
| POR-MINT | Via Porcile 41, mint house with the white stair, semi-basement | 4254 (texture) | 3335.3-3340.3 × −714.9 … −724 | `assets/models/via_porcile_41` (1072 triangles) and the stair in `via_porcile_arredi` | front medium (oblique, rectified); position medium (±0.8 m: the boundary with ARC-H3 is not in the photo, its left edge from the windows' symmetry) |
| POR-PINK | Via Porcile, pink house with the rough stone ground floor | 4258 (texture), 4254 | 3340.3-3349.2 × −715 … −724 | `assets/models/via_porcile_37` (722 triangles) | front medium (oblique; its first 0.6 m out of the photo, plaster); height medium (8 m from the photos: the LiDAR mixes in the taller house behind) |
| POR-056 | Via Porcile 56, white house east of no. 54 | 4257 (texture), 4256 | 3336.4-3342.6 × −709.6 … −701.5 | `assets/models/via_porcile_56` (508 triangles) | front medium (oblique, rectified); height high (LiDAR 8.7 m); the parked scooter and its plate replaced by the wall above it |
| POR-ORA | Via Solferino 17, orange corner house: balcony along the whole side, red awning | 4260 (texture), 4259, 4263, 4251, 4252 | corner 3326.6, −709.4; 6.7 m along Via Solferino | `assets/models/via_solferino_17` (1082 triangles); the awning in `via_porcile_arredi` | Via Solferino side high; length medium (±0.5 m); the side on Via Porcile plaster (low: only seen at a grazing angle); the awning may be rolled up |
| POR-WHITE2 | Via Solferino 13, white house with an iron balcony | 4263 (texture), 4264 | 3.1 m south of POR-ORA | `assets/models/via_solferino_13` (550 triangles) | front high (frontal); position along the street medium (±0.8 m, no LiDAR step between the houses) |
| POR-PINK2 | Pink palazzo of the triangular block between Via Porcile, Via Solferino and Via San Martino | 4261 + 4266 (texture), 4262, 4268, 4259, owner video 9 Dec 2026 | DBGT block EDIFC_79900 | `assets/models/via_solferino_palazzo_rosa` (1182 triangles, regenerated at publish time from `solferino.json`) | the Via Solferino front rectified in true perspective from two photos split at s=7.3 m (no diagonal seam, no duplicated shop door), checked against the video: grey base with white door and steps, shop no. 8, pink ground floor with the Via Solferino sign, terracotta lattice panels, two white balconies; the sloping street (3.0 m at the southern end rising to 4.8 m at the northern) is mapped to true elevation, so thresholds follow the slope and balconies/cornice stay level; openings cut for all three doors and the southern window; sky, lantern and door phone numbers masked; height high (11.5 m, LiDAR 11.7-12.3); the sides on Via Porcile and Via San Martino plaster (low) |
| POR-YEL | Yellow corner house with the grey base, Via San Martino and Via Garibaldi (no. 61): both fronts, the lower east wing, the balconies | 4267, 4269, 4278 (each rectified with `vprect.py`) | south wall 3303.3-3316.1 × −687.8, east wall x 3316.1, diagonal wall from 3316.1, −691.7 to 3308.9, −699.8 | `assets/models/via_san_martino_angolo` (generated at publish time by `assets/src/via_san_martino_angolo.py`, about 5,900 triangles, one 2048×1536 atlas of its own) | Via Garibaldi front and the east face high (frontal rectified photos); Via San Martino medium (the plane of the long balconies is read at 6 m; the far end of the face, past the second door, is assumed); heights from the LiDAR (block 11.0 m, wing 8.0 m); the north and west party walls plain (low); roofs flat as the orthophoto; prolonged north-west along the diagonal wall to meet the west wall's line (owner, 2026-12-19: a lower 8-9 m house, plain apart from two doors and its windows, LiDAR heights; it replaces the generator's residual triangle) |
| POR-WEST | The block between the corner house and the ochre building to its west (osmw1571752591), Via Garibaldi to 3309.5 m north: no building in the world, the orthophoto on the ground | LiDAR roofs only (no photo) | x 3285.1-3303.3, z −709.5 … −688 | the same model, `assets/models/via_san_martino_angolo` | four plain light-yellow volumes that step with the street (tops 12.9, 9.1, 11.3, 13.0 m over the lowest street), a regular rhythm of white-shuttered windows on the Via Garibaldi front and the diagonal wall; the other walls plain; low confidence on the volume limits (LiDAR roof edges), to be replaced by real houses if photos arrive |
| POR-LAMP | Nine wall lanterns (Via Porcile, Via Solferino, Via San Martino, the Archiotto), lit at night | 4237, 4240, 4249-4252, 4258-4262, 4266, 4268 | see `assets/src/porcile.py` | `assets/models/lampioni_porcile` (6966 triangles) | shape high (the black lantern on a scrolled arm, as photographed); positions on the fronts medium (±0.5 m), heights ±0.3 m; the light: a warm point light per lantern (`lights`) and the generic 5 m street lamps removed within 33 m (`clear_lamps`) |
| POR-FURN | Stair of POR-MINT (the stair of POR-S2 is in `via_porcile_43_dettagli`), the red awning, no-parking and P signs, two bollards | 4248, 4249, 4254, 4259, 4260, 4265, 4267 | see `assets/src/porcile.py` | `assets/models/via_porcile_arredi` (1816 triangles) | stair medium (walkable); signs and bollards low-medium (±0.5 m) |
| FOR-STELE | Three travertine steles on plinths, floodlights on top | 4211-4213 | A 3922.3, 107.1; B 3929.3, 119.4; C 3933.2, 135.6 | `assets/models/forni_stele_a`, `_b`, `_c` (168 triangles each) | positions medium (plinth and shadows on the orthophoto); sizes medium for A and C (close photos), low for B; joints every 45 cm as photographed |
| FOR-BAR | Three cast-iron barriers with an X and ball finials | 4210, 4211 | row centre 3920.25, 92.65, heading 73° | `assets/models/forni_barriere` (288 triangles) | shape and size medium (photo); position **low** (from the camera of 4211, GPS error 6 m) |
| FOR-RAIL | Railing along the sea, posts every 1.6 m, five bars, low curb | 4210-4213 | from 3924.0, 91.2 to 3934.9, 135.5, gap at the steps | `assets/models/forni_ringhiera` (2328 triangles) | line medium (orthophoto); heights follow the LiDAR ground; detail medium |
| PEG-PARK (dome) | Geodesic climbing dome, bars in four colours | 4203 | 3243.4, −317.2 | `assets/models/pegli_cupola_giochi` (1940 triangles) | position high (the coloured dome on the orthophoto); size medium (from the photo, 2.6 m across) |
| PEG-PARK (tower) | Play tower with red roof and two yellow slides on a rubber floor | 4204 | 3227.0, −324.0, turned 15° | `assets/models/pegli_torre_giochi` (264 triangles) | position high (red roof and rubber floor on the orthophoto); shape medium-low (generic tower of the same layout and colours, no measurements) |
| PEG-PARK (seesaw) | Red seesaw beside the olive tree | 4203 | 3234.0, −321.5 | `assets/models/pegli_altalena_bilico` (48 triangles) | position **low** (not visible on the orthophoto, placed from the photo); shape medium |
| VEH-GAR | Five parked cars on the south side of Via Garibaldi, facing west, blank plates | 4283-4285, 4290, 4293 | x 3329.0, 3336.5, 3340.6, 3345.5, 3361.0 at z −682.7 (the first at −682.95, so its door opens) | `pipeline/overrides/parking.json` (`gar1`-`gar5`, source `photo`), drawn by the game's fleet (`client/src/car`), models `assets/cars/car_<class>.glb` | **low** for what is parked (it changes every day); class, colour and body shape from the photos (supermini, small hatchback, micro car, small crossover ×2), no make, no real plate; the player can steal and drive them |
| VEH-POR | Grey three-door hatchback parked in Via Porcile, facing west | 4248, 4250 | 3308.6, −713.0 | `pipeline/overrides/parking.json` (source `photo`), as VEH-GAR | as VEH-GAR |
| GAR-LAMP | Six wall lanterns along Via Garibaldi, lit at night | 4275, 4283, 4294-4296, 4301, 4302, 4317, 4323, 4324 | see `LANTERNS_GARIBALDI` in `assets/src/porcile.py` | `assets/models/lampioni_garibaldi` (4644 triangles) | as POR-LAMP: positions on the fronts medium (±1 m along the street, GPS), heights ±0.3 m; the generic street lamps removed within 72 m of the model origin (none stand in the street in the photos) |
| HAR-PERG | The two bar pergolas on the harbour square: dark frame, cream louvres, a screen on the north side, Corten planters, two barrels | 4310-4315 | A 3407.4, −675.0; B 3412.2, −671.0, turned 4.6° | `assets/models/pergole_porto` (3528 triangles) | outline and position medium (2022 orthophoto and photos); clear height and louvre pitch estimated; **seasonal**: bar dehors may change. They replace the two generic gazebos of `piazza_carlo_emanuele` |
| CEN-PAV | Old-town streets: 1 m porphyry-sett pavement along the houses, granite kerb strip, porphyry cubetti in fan arcs in the middle (cubetti only in lanes under 3.2 m), in every street of the PPR old-town perimeter except the squares, the waterfront and the asphalt streets | 4236-4325, contributor's photo of December 2026 | hero areas `pipeline/heroes/centro_storico_{nord,centro,sud}.json` (pavement 10,125 m², kerb 1,648 m², cubetti 30,121 m², from `pipeline/heroes/src/centro_storico.py`) | ground only | outline high (DBGT street areas grown to the house fronts, minus the game's building outlines, the squares, the waterfront, the asphalt and the other hero areas); pavement and kerb textures from the photo; cubetti pattern as photographed |
| SOL-PAV | First stretch of Via Solferino, Piazza della Repubblica to Via Garibaldi: grey stone slabs along the houses, granite bands of 21 cm, river cobbles in mortar 2.27 m wide in the middle, a steel drain grate 0.665 m deep across the street at Via Garibaldi | contributor's photo of December 2026 from Via Garibaldi | surfaces of `pipeline/heroes/piazza_repubblica.json` (`solferino()` in `pipeline/heroes/src/piazza_repubblica.py`), textures from `assets/src/tex_solferino.py` | ground only | widths high (from the photo's perspective, checked against the game's outlines: 5.38 m between the walls in the photo, 5.3-5.6 m in the game; 14.5 m from the grate to the square); textures from the photo, balanced from night light to daylight (colours medium) |
| PEG-GREEN | Piazza Pegli gardens: 19 Phoenix palms, 5 round broadleaf trees, small trees and shrubs, 7 lawn beds, walks of pale beaten earth, box hedges on the beds' outer sides | 4198-4205 | hero area `pipeline/heroes/piazza_pegli.json` (`pipeline/heroes/src/piazza_pegli.py`); hedges `assets/models/pegli_siepi` (2856 triangles, `assets/src/pegli_siepi.py`) | palms high (each lit crown on the 2022 orthophoto; the dark copies 8 m to the north-west are their shadows); heights medium (photos); bed outlines medium (orthophoto, on the garden's grid turned 21°); hedges medium (0.8 m, estimated). The 27 generic island trees in the garden are cleared |

## Planned and partial data

### Piazza Pegli (`piazza-pegli/`, 8 photos)

| Id | What | Photos | Status | Notes |
| --- | --- | --- | --- | --- |
| PEG-MON | Monument under the canopy | 4198 | already in the game (`assets/models/monumento_pegli`) | not redone |
| PEG-PARK | Park: palms, olive, benches, lamps, playground, hedges | 4198-4205 | dome, tower, seesaw, palms, trees, lawns and hedges **done** (above, PEG-GREEN); swings and the small ladder slide (4205) partial data | the swings and the small slide stand on a green rubber floor that the 2022 orthophoto does not show (installed later): their position cannot be measured; benches and lamps: the palms hide them on the orthophoto |
| PEG-W, PEG-NW, PEG-N, PEG-NE, PEG-E | Houses around the square | 4199-4202, 4204 | partial data | seen across the park at 30-60 m: enough for colours, floor count and opening rhythm, not for textures |

### Dietro i Forni (`dietro-i-forni/`, 5 photos)

| Id | What | Photos | Status | Notes |
| --- | --- | --- | --- | --- |
| FOR-STELE, FOR-BAR, FOR-RAIL | Steles, barriers, railing | 4210-4213 | **done** (above) | |
| FOR-PROM | Promenade paving, fan palms, lamps | 4210, 4214 | partial data | lamps and palms too far in the photos to place them better than ±5 m |
| FOR-RED | Red building with arched openings | 4210 | partial data | one oblique view |

### Archiotto, Via Porcile, Via Garibaldi (`archiotto-via-portcile-via-garibaldi/`, 90 photos)

| Id | What | Photos | Status |
| --- | --- | --- | --- |
| ARC-ARCH, ARC-STEPS, ARC-FURN, ARC-FLAGS | Arch, both flights, furniture, flags | 4236-4247 | **done** (above) |
| ARC-ENO, ARC-H1, ARC-H2, ARC-H3 | Houses around the arch | 4236-4246 | **done** (above) |
| ARC-H4 | North face of ARC-H3 on Vico II Eleonora d'Arborea (yuccas, bench) | 4241, 4243 | partial data: 4243 at about 60° to the wall; the furniture in front of it is done (ARC-FURN) |
| ARC-UPW | House on the west side of the upper flight | 4237 | partial data: seen end-on along the steps |
| POR-S1 | Striped corner palazzo | 4247 | **done** (above) |
| POR-S2, POR-LAV, POR-MINT, POR-PINK, POR-056 | Via Porcile houses | 4248-4258 | **done** (above): the place along the street from the LiDAR roof steps, read on 1 m profiles 1.5 m behind the fronts |
| POR-PINKW | Tall pink house west of POR-LAV, 4 floors with balconies | 4249, 4250 | partial data: only its edge is in the photos |
| POR-ORA, POR-WHITE2, POR-PINK2, POR-PINK3, POR-YEL | Houses of Via Solferino and the corner of Via San Martino | 4259-4267 | **done** (above); POR-PINK3 is the southern end of POR-PINK2 |
| POR-WHITE2B | Taller white house with balconies and the pizzeria sign, Via Solferino | 4264, 4265 | partial data: both photos see it at a grazing angle (the vanishing points found are those of the houses across the street) |
| POR-ORA2 | Orange corner house south of Via Garibaldi | 4270, 4271 | not in this area (beyond Via Garibaldi) |
| GAR-W1, GAR-RED, GAR-CREAM, GAR-YEL, GAR-GG | Houses at the west end of Via Garibaldi | 4272-4279 | GAR-W1 **done** (`via_garibaldi_caritas`, the Centro Caritas house, 4270-4277, and the square side from 4099, 4108, 4109); GAR-YEL is POR-YEL above (4278); GAR-RED (4276) planned |
| GAR-ORA, GAR-WHITE, GAR-PINK, GAR-BLUE, GAR-SAL | Via Garibaldi, north side, west | 4280-4285 | GAR-BLUE **done** (above) |
| GAR-WB1 … WB3 | White houses with blue/brown doors | 4286-4289 | GAR-WB2 **done** (above); GAR-WB3 (4288) planned |
| GAR-PAL1, GAR-MUN, GAR-RED2 | Pink palazzo and Mun Giardin bar | 4290-4293, 4325 | GAR-PAL1 and GAR-MUN **done** (above); GAR-RED2 planned |
| GAR-ORA2, GAR-YEL2, GAR-TOG, GAR-BLO | Orange house (green net), yellow houses, Toglo, bloom | 4294-4301 | planned; the green net is temporary and not modelled |
| GAR-PINK13, GAR-PINK7 | Pink palazzo, civic 13 to 5 (nichotel, Farmacia d'Atri) | 4301-4306 | partial data: 4 floors seen from below at 14 mm, balconies hide the upper floors; a front-on series from the opposite pavement is needed for a faithful texture |
| GAR-BANK | Yellow bank palazzo at the corner of the harbour | 4306-4308 | **done** (above) |
| GAR-S1 … S3 | South side of Via Garibaldi: orange buildings, Pizzeria, red palazzo with pilasters | 4317-4324 | GAR-S3 partial data (4323 is at 50° to the front: rectified, the upper floors stretch beyond use) |
| HAR-BLUE, HAR-PINK | Buildings on the harbour square | 4311-4314 | planned |
| HAR-FICUS, HAR-LAMP | Ficus row, lamps with five lights | 4309, 4315 | trees already in the hero area `piazza_carlo_emanuele` |
| HAR-PERG | Bar pergolas (dehors) | 4310-4315 | **done** (above); seasonal licences, may change |

## Vehicles

Parked cars are in 4248-4250, 4268, 4269, 4279-4285, 4290, 4293, 4302, 4311, 4317, 4324; scooters in 4247,
4256, 4257, 4280, 4324. The six the photos show clearly are in `pipeline/overrides/parking.json` with source
`photo` (`VEH-GAR`, `VEH-POR` above). The other parked cars of the town (about 1170) are generated by
`pipeline/survey_parking.py` from the open data (DBGT kerbs and street axes, source `dbgt`): generic cars where
cars usually park, in the shares of classes and colours of the photos, not a record of any real car. Along the
seafront (Lungomare, sea side) 78 more are parked in herringbone (source `ortho`): three rows of stalls broken by the
zebra crossings and the kiosk, 2.47 m apart, slanted 8° off square with the nose to the promenade kerb, as measured
on the regional orthophoto (Regione Sardegna, volo costa 2022, 10 cm/px); each of the 88 stalls is taken with a
chance of 85 % (78 are).

All of them are drawn by the game's fleet (`client/src/car/fleet.ts`, instanced, from
`client/public/world/cars/parked.json` written by `pipeline/build_cars.py`), and the player can steal one, drive it
and leave it elsewhere. The drivable models (`assets/cars/car_<class>.glb`, one per class, with both front doors,
the steering wheel and the wheels as moving parts, a simple interior and the points the game needs) are built by
`assets/src/drivable.py`.

The bodies come from `assets/src/cars.py`, a generator of common European car shapes (no make, no logo):
- **Body.** The body is lofted from four side-view curves (roof line, belt line, sill with the wheel arches, and
  the plan width). These are tuned per class: supermini, small hatchback, three-door, micro car, small crossover.
- **Details.** Windows, lights, grille, plates, door gaps and handles are projected onto the body. The mirrors,
  wipers, wheels (tyre, five-spoke rim) and wheel wells are separate parts.
- **Materials.** These are named `car_*`. The client (`carFinish` in `client/src/models.ts`) gives paint a
  clear coat, and gives paint, glass and chrome a soft sky reflection that dims at night.
- **Plates.** **Number plates are blank** (white with the blue EU band, no characters).

No texture of this round contains a plate or a face. Where a front shows one, `mask` in `houses.py` covers it,
and where a car hides the ground floor the wall band above it is used instead.

## Known differences not fixed here

- **Generic houses of Via Garibaldi.** Their colours come from the generic pass and do not match the photos:
  - the pink nichotel / Farmacia d'Atri palazzo (4301-4306) is white and yellow;
  - the orange pizzeria and the red palazzo with pilasters (4317-4324) are ochre.

  A colour override needs the release build's building ids (OSM ways). These could not be read in this round,
  so this is left for a building override in `pipeline/overrides/buildings/`.

## Assumptions

- **Harbour flower bed:** no drawings of the project were available. The finished design is a low wall people
  can sit on: modelled as squared stone blocks 0.45 m high, 0.40 m thick, granite cap 6 cm with a 3 cm overhang,
  planted soil 10 cm under the cap. Outline from the 2022 orthophoto (before the works). The paving around it is
  the hero area's (`pipeline/heroes/piazza_carlo_emanuele.json`), already finished in the game.
- **POR-054:** depth 8 m (DBGT block depth and the neighbours' roof lines); sides and back plaster `#a9d3a0`;
  flat roof with a 0.3 m parapet.
- **GAR-BANK, the half not photographed:** 4308 shows the three western axes and the entrance; the front is
  assumed symmetric about its centre (not verified: no frontal photo of the eastern half), so the
  photographed half is mirrored onto the other (`mirror` in `houses.py`). The shop signs of the eastern half, if different, are not there.
- **Depth of the Via Garibaldi houses:** to the next roof step on the LiDAR or to the DBGT block's back;
  sides and backs in the plaster colour of the front.
- **ARC-H2:** placed where the LiDAR shows a 9 m roof along the lane; its neighbours are not modelled.
- **Playground:** generic equipment of the same layout and colours; sizes estimated from the photos.
- **Carve strips:** each modelled front also carves a strip 1.8 m deep in front of it, so that a DBGT outline
  drawn a little forward of the real front (as at the bank, 1.2 m) does not hide it.
- **Walls start 2 m below the street**, so that they meet the terrain on sloping streets.

## Temporary elements left out

| Where | What | Photos |
| --- | --- | --- |
| Harbour flower bed | works: mesh fences, red bases, site cabin, dug-out curb, rubble | 4316 |
| Via Garibaldi | green safety net on the orange house | 4294-4297 |
| Via Garibaldi, Via Porcile | red-white barrier tape on the garage | 4272-4274 |
| Everywhere | people, parked cars (as photographed), bins put out, café tables, A-boards, laundry, Christmas garlands, umbrellas | various |

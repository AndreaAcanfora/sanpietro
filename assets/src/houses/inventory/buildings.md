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
| ARC-H2 | House at the Archiotto, civic 12-14, 3 floors, 4 balconies | 4239 (texture) | footprint 3314.6-3322.6 × −730.8 … −724.0, front facing east on the lane | `assets/models/archiotto_12_14` (1970 triangles, texture 748×990) | front high (frontal photo); height high (LiDAR 9 m); position along the lane **low** (±2 m: GPS in a narrow lane, LiDAR roofs merged); top balconies 0.45 m apart in height in the rectification (lens distortion at 14 mm, left as photographed) |
| FOR-STELE | Three travertine steles on plinths, floodlights on top | 4211-4213 | A 3922.3, 107.1; B 3929.3, 119.4; C 3933.2, 135.6 | `assets/models/forni_stele_a`, `_b`, `_c` (168 triangles each) | positions medium (plinth and shadows on the orthophoto); sizes medium for A and C (close photos), low for B; joints every 45 cm as photographed |
| FOR-BAR | Three cast-iron barriers with an X and ball finials | 4210, 4211 | row centre 3920.25, 92.65, heading 73° | `assets/models/forni_barriere` (288 triangles) | shape and size medium (photo); position **low** (from the camera of 4211, GPS error 6 m) |
| FOR-RAIL | Railing along the sea, posts every 1.6 m, five bars, low curb | 4210-4213 | from 3924.0, 91.2 to 3934.9, 135.5, gap at the steps | `assets/models/forni_ringhiera` (2328 triangles) | line medium (orthophoto); heights follow the LiDAR ground; detail medium |
| PEG-PARK (dome) | Geodesic climbing dome, bars in four colours | 4203 | 3243.4, −317.2 | `assets/models/pegli_cupola_giochi` (1940 triangles) | position high (the coloured dome on the orthophoto); size medium (from the photo, 2.6 m across) |
| PEG-PARK (tower) | Play tower with red roof and two yellow slides on a rubber floor | 4204 | 3227.0, −324.0, turned 15° | `assets/models/pegli_torre_giochi` (264 triangles) | position high (red roof and rubber floor on the orthophoto); shape medium-low (generic tower of the same layout and colours, no measurements) |
| PEG-PARK (seesaw) | Red seesaw beside the olive tree | 4203 | 3234.0, −321.5 | `assets/models/pegli_altalena_bilico` (48 triangles) | position **low** (not visible on the orthophoto, placed from the photo); shape medium |
| VEH-GAR | Four parked cars on the south side of Via Garibaldi, generic, blank plates | 4283, 4284, 4290, 4293 | x 3329.0, 3336.5, 3345.5, 3361.0 at z −682.7 | `assets/models/auto_via_garibaldi` (1328 triangles) | **low**: parked cars change every day; class and colour from the photos, no make, no real plate |

## Planned and partial data

### Piazza Pegli (`piazza-pegli/`, 8 photos)

| Id | What | Photos | Status | Notes |
| --- | --- | --- | --- | --- |
| PEG-MON | Monument under the canopy | 4198 | already in the game (`assets/models/monumento_pegli`) | not redone |
| PEG-PARK | Park: palms, olive, benches, lamps, playground, hedges | 4198-4205 | dome, tower, seesaw **done** (above); swings and the small ladder slide (4205) partial data | the swings and the small slide stand on a green rubber floor that the 2022 orthophoto does not show (installed later): their position cannot be measured; benches and lamps: the palms hide them on the orthophoto |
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
| ARC-ARCH | The arch over the stepped lane | 4236, 4238, 4242, 4246 | planned (arch and piers from several sides) |
| ARC-STEPS | Stepped lane through the arch | 4237, 4246 | planned (steps as walkable floors) |
| ARC-ENO, ARC-H1 … H4 | Houses around the arch (Enosim shop, beige, pink striped, grey-green, green wall) | 4236-4245 | ARC-H2 **done** (above); others partial data (oblique) |
| POR-S1, S2 | Striped houses with external stair | 4247-4249 | partial data |
| POR-LAV | Lavender house, garage and red door | 4250 | partial data: the front is frontal, but its place along the lane is not measurable (no LiDAR step, GPS ±8 m) |
| POR-MINT, POR-056, POR-WHITE, POR-PINK | Via Porcile houses east of no. 54 | 4254, 4256-4258 | planned (oblique 14 mm, usable on 2-floor fronts) |
| POR-ORA, POR-PINK2, POR-WHITE2, POR-PINK3, POR-YEL, POR-ORA2 | Houses of the lane down to Via Garibaldi | 4259-4271 | POR-PINK2 partial data (frontal, place along the lane not measurable, as POR-LAV); others partial data |
| GAR-W1, GAR-RED, GAR-CREAM, GAR-YEL, GAR-GG | Houses at the west end of Via Garibaldi | 4272-4279 | GAR-W1 (4273) and GAR-RED (4276) planned |
| GAR-ORA, GAR-WHITE, GAR-PINK, GAR-BLUE, GAR-SAL | Via Garibaldi, north side, west | 4280-4285 | GAR-BLUE **done** (above) |
| GAR-WB1 … WB3 | White houses with blue/brown doors | 4286-4289 | GAR-WB2 **done** (above); GAR-WB3 (4288) planned |
| GAR-PAL1, GAR-MUN, GAR-RED2 | Pink palazzo and Mun Giardin bar | 4290-4293, 4325 | GAR-PAL1 and GAR-MUN **done** (above); GAR-RED2 planned |
| GAR-ORA2, GAR-YEL2, GAR-TOG, GAR-BLO | Orange house (green net), yellow houses, Toglo, bloom | 4294-4301 | planned; the green net is temporary and not modelled |
| GAR-PINK13, GAR-PINK7 | Pink palazzo, civic 13 to 5 (nichotel, Farmacia d'Atri) | 4301-4306 | partial data: 4 floors seen from below at 14 mm, balconies hide the upper floors; a front-on series from the opposite pavement is needed for a faithful texture |
| GAR-BANK | Yellow bank palazzo at the corner of the harbour | 4306-4308 | **done** (above) |
| GAR-S1 … S3 | South side of Via Garibaldi: orange buildings, Pizzeria, red palazzo with pilasters | 4317-4324 | GAR-S3 partial data (4323 is at 50° to the front: rectified, the upper floors stretch beyond use) |
| HAR-BLUE, HAR-PINK | Buildings on the harbour square | 4311-4314 | planned |
| HAR-FICUS, HAR-LAMP | Ficus row, lamps with five lights | 4309, 4315 | trees already in the hero area `piazza_carlo_emanuele` |
| HAR-PERG | Bar pergolas (dehors) | 4310-4315 | planned as low-confidence furniture: seasonal licences, may change |

## Vehicles

Parked cars are in 4248-4250, 4268, 4269, 4279-4285, 4290, 4293, 4302, 4311, 4317, 4324; scooters in 4247,
4256, 4257, 4280, 4324. Four cars of the south side of Via Garibaldi are modelled (`VEH-GAR` above, from
`assets/src/auto.py`): generic bodies of the class and colour seen (compact, small hatchback, small SUV), **blank
number plates**, no make. The others are not modelled: parked cars change every day. No texture of this round
contains a plate or a face (`mask` in `houses.py` covers them where a front shows one, with the wall band above
it where a car hides the ground floor).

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

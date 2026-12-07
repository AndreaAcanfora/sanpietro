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

## Planned and partial data

### Piazza Pegli (`piazza-pegli/`, 8 photos)

| Id | What | Photos | Status | Notes |
| --- | --- | --- | --- | --- |
| PEG-MON | Monument under the canopy | 4198 | already in the game (`assets/models/monumento_pegli`) | not redone |
| PEG-PARK | Park: palms, olive, benches, lamps, playground (dome, slide, swings, seesaw), hedges | 4198-4205 | planned | street furniture; palms and benches are permanent; the playground is permanent equipment |
| PEG-W, PEG-NW, PEG-N, PEG-NE, PEG-E | Houses around the square | 4199-4202, 4204 | partial data | seen across the park at 30-60 m: enough for colours, floor count and opening rhythm, not for textures |

### Dietro i Forni (`dietro-i-forni/`, 5 photos)

| Id | What | Photos | Status | Notes |
| --- | --- | --- | --- | --- |
| FOR-STELE | Two white stone steles on stepped plinths | 4211-4213 | planned | simple solids, measurable from 4212 |
| FOR-BAR | Iron barriers with an X (row across the promenade) | 4210, 4211 | planned | permanent street furniture |
| FOR-RAIL | Railing along the sea | 4210-4212 | planned | |
| FOR-PROM | Promenade paving, fan palms, lamps | 4210, 4214 | planned | |
| FOR-RED | Red building with arched openings | 4210 | partial data | one oblique view |

### Archiotto, Via Porcile, Via Garibaldi (`archiotto-via-portcile-via-garibaldi/`, 90 photos)

| Id | What | Photos | Status |
| --- | --- | --- | --- |
| ARC-ARCH | The arch over the stepped lane | 4236, 4238, 4242, 4246 | planned (arch and piers from several sides) |
| ARC-STEPS | Stepped lane through the arch | 4237, 4246 | planned (steps as walkable floors) |
| ARC-ENO, ARC-H1 … H4 | Houses around the arch (Enosim shop, beige, pink striped, grey-green, green wall) | 4236-4245 | ARC-H2 planned (4239 frontal); others partial data (oblique) |
| POR-S1, S2 | Striped houses with external stair | 4247-4249 | partial data |
| POR-LAV | Lavender house, garage and red door | 4250 | planned (frontal; the parked car's plate is masked) |
| POR-MINT, POR-056, POR-WHITE, POR-PINK | Via Porcile houses east of no. 54 | 4254, 4256-4258 | planned (oblique 14 mm, usable on 2-floor fronts) |
| POR-ORA, POR-PINK2, POR-WHITE2, POR-PINK3, POR-YEL, POR-ORA2 | Houses of the lane down to Via Garibaldi | 4259-4271 | POR-PINK2 planned (4261 frontal); others partial data |
| GAR-W1, GAR-RED, GAR-CREAM, GAR-YEL, GAR-GG | Houses at the west end of Via Garibaldi | 4272-4279 | GAR-W1 (4273) and GAR-RED (4276) planned |
| GAR-ORA, GAR-WHITE, GAR-PINK, GAR-BLUE, GAR-SAL | Via Garibaldi, north side, west | 4280-4285 | GAR-BLUE (4283) planned |
| GAR-WB1 … WB3 | White houses with blue/brown doors | 4286-4289 | GAR-WB2 (4287), GAR-WB3 (4288) planned |
| GAR-PAL1, GAR-MUN, GAR-RED2 | Pink palazzo and Mun Giardin bar | 4290-4293, 4325 | planned (4290, 4292 frontal) |
| GAR-ORA2, GAR-YEL2, GAR-TOG, GAR-BLO | Orange house (green net), yellow houses, Toglo, bloom | 4294-4301 | planned; the green net is temporary and not modelled |
| GAR-PINK13, GAR-PINK7 | Pink palazzo, civic 13 to 5 (nichotel, Farmacia d'Atri) | 4301-4306 | partial data: 4 floors seen from below at 14 mm, balconies hide the upper floors; a front-on series from the opposite pavement is needed for a faithful texture |
| GAR-BANK | Yellow bank palazzo at the corner of the harbour | 4306-4308 | planned (4308 frontal) |
| GAR-S1 … S3 | South side of Via Garibaldi: orange buildings, Pizzeria, red palazzo with pilasters | 4317-4324 | GAR-S3 planned (4323) |
| HAR-BLUE, HAR-PINK | Buildings on the harbour square | 4311-4314 | planned |
| HAR-FICUS, HAR-LAMP | Ficus row, lamps with five lights | 4309, 4315 | trees already in the hero area `piazza_carlo_emanuele` |
| HAR-PERG | Bar pergolas (dehors) | 4310-4315 | planned as low-confidence furniture: seasonal licences, may change |

## Vehicles

Parked cars are in 4248-4250, 4268, 4269, 4279-4285, 4290, 4293, 4302, 4311, 4317, 4324; scooters in 4247,
4256, 4257, 4280, 4324. None is modelled yet. When they are, they will be generic models of the same class and
colour, **without the real number plates** (blank or fictional plates); no texture of this round contains a plate
or a face (`mask` in `houses.py` blurs them where a front shows one).

## Assumptions

- **Harbour flower bed:** no drawings of the project were available. The finished design is a low wall people
  can sit on: modelled as squared stone blocks 0.45 m high, 0.40 m thick, granite cap 6 cm with a 3 cm overhang,
  planted soil 10 cm under the cap. Outline from the 2022 orthophoto (before the works). The paving around it is
  the hero area's (`pipeline/heroes/piazza_carlo_emanuele.json`), already finished in the game.
- **POR-054:** depth 8 m (DBGT block depth and the neighbours' roof lines); sides and back plaster `#a9d3a0`;
  flat roof with a 0.3 m parapet.
- **Walls start 2 m below the street**, so that they meet the terrain on sloping streets.

## Temporary elements left out

| Where | What | Photos |
| --- | --- | --- |
| Harbour flower bed | works: mesh fences, red bases, site cabin, dug-out curb, rubble | 4316 |
| Via Garibaldi | green safety net on the orange house | 4294-4297 |
| Via Garibaldi, Via Porcile | red-white barrier tape on the garage | 4272-4274 |
| Everywhere | people, parked cars (as photographed), bins put out, café tables, A-boards, laundry, Christmas garlands, umbrellas | various |

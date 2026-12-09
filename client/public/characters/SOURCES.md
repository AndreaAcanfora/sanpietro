# Character sources

All characters except Gian are by Grab3D (https://grab3d.com), licence CC0 (no attribution required,
commercial use allowed), downloaded in their rigged version (24-bone rig, clips "walk" and "run"); Gian is
derived from one of them (see below). The game lists them in `client/src/characters.ts`.

| id | file (phones / desktop) | Grab3D model |
|---|---|---|
| bagnante | `player.glb` / `player_hd.glb` | "Woman Base Mesh – Rigged", https://grab3d.com/models/characters/woman-base-character/ |
| pescatore | `pescatore.glb` / `pescatore_hd.glb` | "Fisherman", https://grab3d.com/models/characters/fisherman/ |
| ragazzo | `ragazzo.glb` / `ragazzo_hd.glb` | "Man in T-Shirt", https://grab3d.com/models/characters/man-in-t-shirt/ |
| manager | `manager.glb` / `manager_hd.glb` | "Business Woman", https://grab3d.com/models/characters/business-woman/ |
| escursionista | `escursionista.glb` / `escursionista_hd.glb` | "Hiker", https://grab3d.com/models/characters/hiker/ |
| meccanica | `meccanica.glb` / `meccanica_hd.glb` | "Female Mechanic", https://grab3d.com/models/characters/female-mechanic/ |
| gian | `gian.glb` / `gian_hd.glb` | Derived from "Man in T-Shirt" (ragazzo) by `scripts/make_gian.py`, from a reference video supplied by the contributor himself (170 cm, 60 kg; charcoal zip-up hoodie with cream-lined hood, grey sweatpants, black sneakers). The face texture is projected from four crops of that video (front, three-quarter, profile, back of head), kept as `scripts/assets/gian_face.jpg` so the model can be regenerated; the video itself is not in the repository. |

Processing with `scripts/optimize_glb.py`:
- phones: `<id>.glb`, default options (300k → ~36k triangles, 1024 px textures)
- desktop: `<id>_hd.glb`, `--ratio 0.35 --error 0.005 --max 2048` (~105k triangles, 2048 px)
- `player_hd.glb` in the repository is the original download (300k triangles); the Vite build
  simplifies it into `dist` at the desktop ratio above (`scripts/simplify_glb.mjs`, wired in
  `client/vite.config.ts`), so the game serves the 105k version
- Gian needs no build-time simplification: `scripts/make_gian.py` derives `gian.glb` from the already
  processed `ragazzo.glb` and `gian_hd.glb` from `ragazzo_hd.glb`, so they are already at the phone and
  desktop sizes (38,894 and 107,896 triangles, 1024 px and 2048 px textures; the extra ~2.9k triangles
  over ragazzo are the added hood, zip, drawstrings and pocket)

`<id>.jpg` are portraits for the character picker, rendered from the desktop models (CC0, except Gian's,
rendered from the derived model above).

To add a character, download its rigged GLB, make both versions with the commands above, render a 128×192
portrait and add a line to `CHARACTERS`. The test `client/test/characters.test.ts` checks the files, the rig and
the clips.

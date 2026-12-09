# Character sources

All characters are by Grab3D (https://grab3d.com), licence CC0 (no attribution required, commercial use
allowed), downloaded in their rigged version (24-bone rig, clips "walk" and "run"). The game lists them in
`client/src/characters.ts`.

| id | file (phones / desktop) | Grab3D model |
|---|---|---|
| bagnante | `player.glb` / `player_hd.glb` | "Woman Base Mesh – Rigged", https://grab3d.com/models/characters/woman-base-character/ |
| pescatore | `pescatore.glb` / `pescatore_hd.glb` | "Fisherman", https://grab3d.com/models/characters/fisherman/ |
| ragazzo | `ragazzo.glb` / `ragazzo_hd.glb` | "Man in T-Shirt", https://grab3d.com/models/characters/man-in-t-shirt/ |
| manager | `manager.glb` / `manager_hd.glb` | "Business Woman", https://grab3d.com/models/characters/business-woman/ |
| escursionista | `escursionista.glb` / `escursionista_hd.glb` | "Hiker", https://grab3d.com/models/characters/hiker/ |
| meccanica | `meccanica.glb` / `meccanica_hd.glb` | "Female Mechanic", https://grab3d.com/models/characters/female-mechanic/ |

Processing with `scripts/optimize_glb.py`:
- phones: `<id>.glb`, default options (300k → ~36k triangles, 1024 px textures)
- desktop: `<id>_hd.glb`, `--ratio 0.35 --error 0.005 --max 2048` (~105k triangles, 2048 px)
- `player_hd.glb` in the repository is the original download (300k triangles); the Vite build
  simplifies it into `dist` at the desktop ratio above (`scripts/simplify_glb.mjs`, wired in
  `client/vite.config.ts`), so the game serves the 105k version

`<id>.jpg` are portraits for the character picker, rendered from the desktop models (CC0).

To add a character, download its rigged GLB, make both versions with the commands above, render a 128×192
portrait and add a line to `CHARACTERS`. The test `client/test/characters.test.ts` checks the files, the rig and
the clips.

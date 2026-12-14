# Weapon sources

`smg.gltf` is "Compact submachine gun" from 3DAssets.dev
(https://3dassets.dev/assets/fps-weapon-set-and-firing-range-smg-e216f9a5), licence CC0 1.0 Universal
(https://creativecommons.org/publicdomain/zero/1.0/): no attribution required, commercial use allowed.
Downloaded as a GLB and repacked losslessly as glTF with the same buffer embedded (geometry, materials and
clips unchanged): 11,324 triangles, 7 meshes, 5 materials, 0.071 x 0.26 x 0.561 m, with the clips
`stock-open`, `stock-close`, `magazine-open` and `magazine-close` (each a 2.4 s slide: the stock 13 cm back,
the magazine 17 cm down). The game loads it in `client/src/weapon.ts`; it is the gun a desktop swaps to with
the mouse wheel (`client/src/combat.ts`, `client/src/gunplay.ts`).

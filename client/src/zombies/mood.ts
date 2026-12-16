import * as THREE from 'three';

/**
 * The light of the town during the horde (main.ts, after the day and night have set theirs each frame): a heavy,
 * greyish haze close in, a pale sun behind it, no blue sky (main.ts shows the haze instead), the colours drained. `k` from 0 (the island as it
 * is) to 1 (the horde in full); it only scales what the day-night cycle set, so morning, noon and night stay
 * themselves, only bleaker. Nothing added to the scene and no material changed: no shader compiles.
 */
export interface Lights {
  fog: THREE.FogExp2;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: { material: { uniforms: Record<string, { value: number }> } };
}

const PALE_SUN = new THREE.Color(0.86, 0.85, 0.78);
const SICK_SKY = new THREE.Color(0.55, 0.6, 0.56);
const c = new THREE.Color();

export function grimTown(k: number, l: Lights) {
  k = Math.min(1, Math.max(0, k));
  if (k === 0) return;
  // the haze: the fog's own colour drained of blue and darkened, and much thicker (a few hundred metres)
  const f = l.fog.color, lum = 0.3 * f.r + 0.59 * f.g + 0.11 * f.b;
  c.setRGB(lum * 0.6, lum * 0.62, lum * 0.56);
  f.lerp(c, k);
  // the horde's own streets stay clear (40 m: 87%), the far town fades (120 m: 30%), the hills are gone
  l.fog.density = THREE.MathUtils.lerp(l.fog.density, 0.009, k);
  l.sun.intensity *= 1 - 0.55 * k;
  l.sun.color.lerp(PALE_SUN, k);
  l.hemi.intensity *= 1 - 0.4 * k;
  l.hemi.color.lerp(SICK_SKY, 0.8 * k);
  const u = l.sky.material.uniforms;
  u.turbidity.value = THREE.MathUtils.lerp(u.turbidity.value, 16, k);
  u.rayleigh.value = THREE.MathUtils.lerp(u.rayleigh.value, 0.3, k);
  u.mieCoefficient.value = THREE.MathUtils.lerp(u.mieCoefficient.value, 0.025, k);
}

import * as THREE from 'three';

/**
 * The sea: a swell that really moves the surface (a few long waves, calmer in the shallows, flat far away), the
 * same height for the swimmers (heightAt), small moving ripples in the normals, fresnel to the sky colour, sun
 * glint; colour, transparency and foam from the depth of the sea floor around the player (a depth map built from
 * the terrain), and the underside seen from below the surface when diving.
 */

/** the swell: direction (normalised in code), wavelength m, amplitude m */
const SWELL: [number, number, number, number][] = [
  [1, 0.3, 38, 0.11], [-0.4, 1, 21, 0.065], [0.8, -0.7, 11, 0.03],
];
const G = 9.81;
const WAVES = SWELL.map(([dx, dz, len, amp]) => {
  const l = Math.hypot(dx, dz), k = (2 * Math.PI) / len;
  return { dx: dx / l, dz: dz / l, k, amp, w: Math.sqrt(G * k) };   // deep-water dispersion
});
/** the swell is full where the sea is deeper than this, nothing on the beach */
const CALM: [number, number] = [0.3, 5];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** height of the sea surface (m) at (x, z), time t, over a sea floor `depth` m down */
export function swell(x: number, z: number, t: number, depth: number): number {
  let h = 0;
  for (const v of WAVES) h += v.amp * Math.sin(v.k * (v.dx * x + v.dz * z) - v.w * t);
  return h * smooth(CALM[0], CALM[1], depth);
}

/**
 * Water that is not open sea, tinted by where it is: the two harbour basins of Carloforte (the ferry port
 * to the north and the marina to the south) are a little dirty, so their water is murkier and greener
 * than the sea outside the breakwaters, and the salt pans south of the town are milky pale pink-white
 * with the salt. Each zone is a rotated ellipse over its basin (centre and radii in local metres, from
 * the orthophoto/OSM coastline) with a soft edge, so the colour fades out through the harbour mouths
 * instead of ending on a line; over land the ellipse is under the terrain and never seen. The same
 * weights are computed in the fragment shader from these constants.
 */
export interface WaterZone { cx: number; cz: number; rx: number; rz: number; rot: number }
export const HARBOUR_ZONES: WaterZone[] = [
  { cx: 3680, cz: -920, rx: 350, rz: 185, rot: -0.12 },   // ferry port, north basin
  { cx: 3670, cz: -350, rx: 370, rz: 360, rot: 0.1 },     // marina, south basin
];
export const SALT_ZONE: WaterZone = { cx: 3260, cz: 450, rx: 380, rz: 690, rot: -0.14 };

/** 1 well inside the zone's ellipse, fading to 0 at its edge (the outer fifth is the feather) */
export function zoneWeight(zone: WaterZone, x: number, z: number): number {
  const dx = x - zone.cx, dz = z - zone.cz;
  const c = Math.cos(zone.rot), s = Math.sin(zone.rot);
  const d = Math.hypot((dx * c - dz * s) / zone.rx, (dx * s + dz * c) / zone.rz);
  return 1 - smooth(0.8, 1, d);
}

/** how much harbour water and how much salt-pan water there is at (x, z), each 0..1 */
export function waterTints(x: number, z: number): [number, number] {
  return [Math.max(...HARBOUR_ZONES.map((zone) => zoneWeight(zone, x, z))), zoneWeight(SALT_ZONE, x, z)];
}

const MAP = 160;          // depth map: texels per side (4 m a texel over the span)
const SPAN = 640;         // metres covered, centred on the player
const MAXD = 10;          // depths stored up to this (m)

export interface Water {
  mesh: THREE.Mesh;
  /** sea surface height at (x, z) now */
  heightAt(x: number, z: number): number;
  /** rebuild the depth map around (x, z) when the player went far or the terrain under it changed */
  depthAround(x: number, z: number, force?: boolean): void;
  update(t: number, sun?: THREE.Vector3, sky?: THREE.Color, spec?: number, night?: number): void;
}

export function createWater(sunDir: THREE.Vector3, skyColor: THREE.Color, ground: (x: number, z: number) => number): Water {
  const depthData = new Uint8Array(MAP * MAP).fill(255);
  const depthTex = new THREE.DataTexture(depthData, MAP, MAP, THREE.RedFormat, THREE.UnsignedByteType);
  depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter;
  depthTex.needsUpdate = true;
  const swellU = WAVES.map((v) => new THREE.Vector4(v.dx, v.dz, v.k, v.amp));
  const omega = new THREE.Vector3(...WAVES.map((v) => v.w));
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSun: { value: sunDir.clone() },
      uSky: { value: skyColor.clone() },
      uSpec: { value: 1 },
      uNight: { value: 0 },
      uDeep: { value: new THREE.Color(0x0b4a73) },
      uShallow: { value: new THREE.Color(0x1d7fae) },
      // the azure of a shallow sandy bottom in Sardinia: this is the colour the sea is seen in
      // over the first metre or so, where the floor still shows through it
      uLagoon: { value: new THREE.Color(0x2fb4d6) },
      // harbour water a little dirty: murky olive-green, and the salt pans milky pale pink-white
      uHarbour: { value: new THREE.Color(0x3a4f38) },
      uSalt: { value: new THREE.Color(0xd09a86) },
      uZones: { value: [...HARBOUR_ZONES, SALT_ZONE].map((z) => new THREE.Vector4(z.cx, z.cz, z.rx, z.rz)) },
      uZoneRot: { value: [...HARBOUR_ZONES, SALT_ZONE].map((z) => z.rot) },
      uDepth: { value: depthTex },
      uDepthBox: { value: new THREE.Vector4(0, 0, 1 / SPAN, 1 / SPAN) },
      uSwell: { value: swellU },
      uOmega: { value: omega },
    },
  ]);
  uniforms.uDepth.value = depthTex;               // merge() clones textures
  const common = /* glsl */ `
    uniform sampler2D uDepth; uniform vec4 uDepthBox; uniform float uTime;
    uniform vec4 uSwell[3]; uniform vec3 uOmega;
    float seaDepth(vec2 p) {
      vec2 uv = (p - uDepthBox.xy) * uDepthBox.zw;
      if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return ${MAXD.toFixed(1)};
      return texture2D(uDepth, uv).r * ${MAXD.toFixed(1)};
    }
    // swell height and slope (d/dx, d/dz), as swell() in water.ts
    vec3 swell(vec2 p, float calm) {
      vec3 r = vec3(0.0);
      for (int i = 0; i < 3; i++) {
        vec4 s = uSwell[i];
        float ph = s.z * dot(s.xy, p) - uOmega[i] * uTime;
        r.x += s.w * sin(ph);
        r.yz += s.w * s.z * cos(ph) * s.xy;
      }
      return r * calm;
    }`;
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    fog: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      ${common}
      varying vec3 vW; varying vec2 vSlope; varying float vDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float dist = length(cameraPosition.xz - wp.xz);
        vDepth = seaDepth(wp.xz);
        // flat far away (coarse grid), calm in the shallows
        float calm = smoothstep(${CALM[0].toFixed(1)}, ${CALM[1].toFixed(1)}, vDepth) * (1.0 - smoothstep(350.0, 900.0, dist));
        vec3 s = swell(wp.xz, calm);
        wp.y += s.x;
        vSlope = s.yz;
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      ${common}
      uniform vec3 uSun; uniform vec3 uSky; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uLagoon;
      uniform vec3 uHarbour; uniform vec3 uSalt; uniform vec4 uZones[3]; uniform float uZoneRot[3];
      uniform float uSpec; uniform float uNight;
      // zoneWeight() in water.ts: 1 inside the zone's ellipse, feathered over its outer fifth
      float zoneW(int i, vec2 p) {
        vec4 zone = uZones[i];
        vec2 d = p - zone.xy;
        float c = cos(uZoneRot[i]), s = sin(uZoneRot[i]);
        float e = length(vec2((d.x * c - d.y * s) / zone.z, (d.x * s + d.y * c) / zone.w));
        return 1.0 - smoothstep(0.8, 1.0, e);
      }
      varying vec3 vW; varying vec2 vSlope; varying float vDepth;
      vec2 wave(vec2 p, vec2 d, float f, float s, float a) {
        float ph = dot(p, d) * f + uTime * s;
        return d * cos(ph) * a * f;
      }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vW.xz;
        float depth = seaDepth(p);
        vec2 g = wave(p, normalize(vec2(1.0, 0.3)), 0.21, 1.1, 0.06)
               + wave(p, normalize(vec2(-0.4, 1.0)), 0.37, 1.6, 0.035)
               + wave(p, normalize(vec2(0.8, -0.7)), 0.83, 2.3, 0.018)
               + wave(p, normalize(vec2(-0.9, -0.2)), 1.71, 3.1, 0.008)
               + wave(p, normalize(vec2(0.2, 0.9)), 3.3, 4.2, 0.004);
        float dist = length(cameraPosition - vW);
        g *= 1.0 / (1.0 + dist / 250.0); // small waves fade out: no moire at distance
        g += vSlope;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float dark = mix(1.0, 0.06, uNight);
        if (!gl_FrontFacing) {
          // from below: the sky through the "Snell window" straight up, the sea reflected at grazing angles
          float up = clamp(-v.y, 0.0, 1.0);
          vec3 below = vec3(0.03, 0.2, 0.25) * dark;
          vec3 col = mix(below, uSky * 1.15, smoothstep(0.62, 0.86, up));
          gl_FragColor = vec4(col, 0.96);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
          return;
        }
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 h = normalize(v + uSun);
        float spec = pow(max(dot(n, h), 0.0), 380.0) * 6.0 * uSpec;
        // azure over the shallow floor, through blue to deep blue offshore: the shallower the
        // floor, the more azure the water over it, and the floor itself (terrain.ts seabed) is
        // still seen through the first metres
        vec3 body = mix(uLagoon, uShallow, smoothstep(0.35, 2.2, depth));
        body = mix(body, uDeep, smoothstep(2.2, 8.0, depth));
        // the harbour basins a little dirty, the salt pans milky with salt (see HARBOUR_ZONES/SALT_ZONE):
        // tinted by place, not by depth, so the pans keep their colour beyond the depth map too
        float harbour = max(zoneW(0, p), zoneW(1, p));
        float salt = zoneW(2, p);
        body = mix(body, uHarbour, harbour * 0.82);
        body = mix(body, uSalt, salt * 0.9);
        body *= dark;
        vec3 col = mix(body, uSky, fres * 0.7) + vec3(1.0, 0.95, 0.85) * spec;
        // see-through near the camera (more in the shallows, but never so clear that the sea
        // loses its azure), opaque further away so the edge of the far terrain never shows through
        float alpha = clamp(0.48 + fres * 0.9 + spec, 0.0, 0.97);
        alpha *= mix(0.82, 1.0, smoothstep(0.2, 3.0, depth));
        // and deeper water hides the floor, as the real sea does
        alpha = mix(alpha, 0.94, smoothstep(2.5, 7.0, depth));
        alpha = mix(alpha, 1.0, smoothstep(250.0, 1400.0, dist));
        // dirty harbour water and salty pan water are not see-through: the floor does not show in them
        alpha = max(alpha, harbour * 0.93);
        alpha = mix(alpha, 0.94, salt);
        // foam where the water meets the shore, breaking with the swell, and a little on the crests
        float shore = 1.0 - smoothstep(0.05, 0.55, depth);
        float crest = smoothstep(0.08, 0.16, vSlope.x * vSlope.x + vSlope.y * vSlope.y) * 0.35;
        float pattern = noise(p * 1.3 + vec2(uTime * 0.35, -uTime * 0.2)) * 0.6 + noise(p * 4.1 - uTime * 0.5) * 0.4;
        float foam = clamp((shore * (0.55 + 0.6 * sin(uTime * 1.4 - depth * 9.0)) + crest) * smoothstep(0.35, 0.75, pattern), 0.0, 1.0);
        foam *= 1.0 - salt * 0.85;   // the pans are shallow everywhere but they are not a shoreline
        foam *= 1.0 - smoothstep(150.0, 400.0, dist);
        col = mix(col, vec3(0.93, 0.96, 0.97) * mix(1.0, 0.15, uNight), foam * 0.85);
        alpha = max(alpha, foam * 0.9);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // a grid fine near the player (2 m, the swell needs it) and coarse far away: with one huge quad the depth
  // interpolated across the clipped triangles is off by metres, and the sea showed through low streets of the
  // town (Via Vittorio Emanuele, 1.3 m above sea level). The mesh moves with the player in 2 m steps.
  const steps: number[] = [];
  for (let d = 0; d <= 64; d += 2) steps.push(d);
  for (let d = 64 * 1.12; d < 30000; d *= 1.12) steps.push(Math.round(d));
  steps.push(30000);
  const xs = [...steps.slice(1).reverse().map((d) => -d), ...steps];
  const pos: number[] = [], idx: number[] = [];
  for (const z of xs) for (const x of xs) pos.push(x, 0, z);
  const n = xs.length;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  let time = 0;
  let cx = Infinity, cz = Infinity;
  return {
    mesh,
    heightAt: (x, z) => swell(x, z, time, -ground(x, z)),
    depthAround(x, z, force = false) {
      // rebuilding samples the ground MAP x MAP times: only when the player really moved,
      // even when forced by a terrain tile arriving (the depth under the player barely changes)
      if (Math.hypot(x - cx, z - cz) < (force ? 40 : SPAN / 4)) return;
      cx = Math.round(x / 8) * 8; cz = Math.round(z / 8) * 8;
      const x0 = cx - SPAN / 2, z0 = cz - SPAN / 2, step = SPAN / MAP;
      for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
        const d = -ground(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
        depthData[j * MAP + i] = Math.round((Math.min(Math.max(d, 0), MAXD) / MAXD) * 255);
      }
      depthTex.needsUpdate = true;
      uniforms.uDepthBox.value.set(x0, z0, 1 / SPAN, 1 / SPAN);
    },
    update: (t, sun, sky, spec, night) => {
      time = t;
      uniforms.uTime.value = t;
      if (sun) uniforms.uSun.value.copy(sun);
      if (sky) uniforms.uSky.value.copy(sky);
      if (spec !== undefined) uniforms.uSpec.value = spec;
      if (night !== undefined) uniforms.uNight.value = night;
    },
  };
}

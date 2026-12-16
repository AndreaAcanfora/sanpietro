import * as THREE from 'three';
import { MeshBasicNodeMaterial, PointsNodeMaterial } from 'three/webgpu';
import { attribute, cameraPosition, clamp, cos, dot, float, floor, fract, frontFacing, length, max, mix, modelWorldMatrix, normalize, positionGeometry, positionLocal, positionWorld, pow, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, viewportSize } from 'three/tsl';

// TSL equivalents of the GLSL ShaderMaterials, built only in the lazy WebGPU chunk.
// Call sites keep their GLSL material for the default WebGL renderer and ask the
// backend registry (backend.ts) for these by name; see webgpu.ts.
type N = any;
import { simpleNodeMaterial } from './webgpu-materials-simple';
import { complexNodeMaterial } from './webgpu-materials-complex';

function sandPrints(): THREE.Material {
  const uT = uniform(0);
  const age = uT.sub(attribute('aBirth', 'float') as N);
  const life = attribute('aLife', 'float') as N;
  const vA = age.lessThan(0).or(age.greaterThan(life)).select(float(0),
    float(1).sub(smoothstep(life.mul(0.55), life, age))).toVarying('vA');
  const ellipse = (p: N, c: N, r: N) => {
    const d = p.sub(c).div(r);
    return float(1).sub(smoothstep(0.72, 1.0, d.dot(d)));
  };
  const p = uv();
  const print = max(ellipse(p, vec2(0.5, 0.68), vec2(0.34, 0.30)), ellipse(p, vec2(0.5, 0.16), vec2(0.28, 0.15)));
  const rim = max(ellipse(p, vec2(0.56, 0.70), vec2(0.40, 0.35)), ellipse(p, vec2(0.56, 0.18), vec2(0.34, 0.19)))
    .mul(float(1).sub(print));
  const col = mix(vec3(0.30, 0.25, 0.18), vec3(0.85, 0.78, 0.62), rim);
  const a = vA.mul(max(print.mul(0.42), rim.mul(0.30)));
  const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  mat.colorNode = vec4(col, a);
  mat.maskNode = a.greaterThanEqual(0.01);
  (mat as N).uniforms = { uT };
  return mat;
}

function sandGrains(): THREE.Material {
  const uT = uniform(0);
  const age = uT.sub(attribute('aBirth', 'float') as N);
  const life = attribute('aLife', 'float') as N;
  const vA = age.lessThan(0).or(age.greaterThan(life)).select(float(0), float(1).sub(age.div(life))).toVarying('vA');
  const d = length((positionGeometry as N).xy);
  const a = float(1).sub(smoothstep(0.25, 0.5, d)).mul(vA).mul(0.85);
  const mat = new PointsNodeMaterial({ transparent: true, depthWrite: false, sizeAttenuation: true });
  // GLSL: clamp(90 / -mv.z, 1, 5) px; node points scale sizeNode by half the viewport height
  mat.sizeNode = vA.lessThanEqual(0).select(float(0), float(180).div(viewportSize.y)) as N;
  mat.colorNode = vec4(vec3(0.78, 0.68, 0.50), a);
  mat.maskNode = a.greaterThanEqual(0.02);
  (mat as N).uniforms = { uT };
  return mat;
}

function carSkid(): THREE.Material {
  const a = attribute('alpha', 'float') as N;
  const t = attribute('tone', 'float') as N;
  const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.colorNode = vec4(mix(vec3(0.05), vec3(0.21, 0.16, 0.1), t), a.mul(mix(float(0.55), float(0.42), t)));
  return mat;
}

function carParticles(additive: boolean): THREE.Material {
  const a = attribute('alpha', 'float') as N;
  const c = attribute('color', 'vec3') as N;
  const size = attribute('size', 'float') as N;
  const d = length((positionGeometry as N).xy);
  const mat = new PointsNodeMaterial({ transparent: true, depthWrite: false, sizeAttenuation: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  // GLSL: size * 600 / -mv.z px
  mat.sizeNode = size.mul(1200).div(viewportSize.y) as N;
  mat.colorNode = vec4(c, a.mul(smoothstep(0.5, 0.15, d)));
  mat.maskNode = d.lessThanEqual(0.5);
  return mat;
}

function water(uniforms: Record<string, { value: any }>): THREE.Material {
  const uTime = (uniform as N)(0).onRenderUpdate(() => uniforms.uTime.value);
  const uSpec = (uniform as N)(1).onRenderUpdate(() => uniforms.uSpec.value);
  const uNight = (uniform as N)(0).onRenderUpdate(() => uniforms.uNight.value);
  const uSun = (uniform as N)(uniforms.uSun.value);   // shared Vector3/Color/Vector4 objects: .copy/.set just work
  const uSky = (uniform as N)(uniforms.uSky.value);
  const uDeep = (uniform as N)(uniforms.uDeep.value);
  const uShallow = (uniform as N)(uniforms.uShallow.value);
  const uLagoon = (uniform as N)(uniforms.uLagoon.value);
  const uHarbour = (uniform as N)(uniforms.uHarbour.value);
  const uSalt = (uniform as N)(uniforms.uSalt.value);
  const depthTex = texture(uniforms.uDepth.value);
  const harbourTex = texture(uniforms.uHarbourMask.value);
  const saltTex = texture(uniforms.uSaltMask.value);
  const mask = (tex: N, box: N, p: N, outside: number) => {
    const t = p.sub(box.xy).mul(box.zw);
    const inside = t.x.greaterThan(0).and(t.y.greaterThan(0)).and(t.x.lessThan(1)).and(t.y.lessThan(1));
    return inside.select(tex.sample(t).r, float(outside));
  };
  const seaDepth = (p: N) => mask(depthTex, (uniform as N)(uniforms.uDepthBox.value), p, 1).mul(10);
  const zone = (tex: N, boxObj: any, p: N) => mask(tex, (uniform as N)(boxObj), p, 0);
  // swell height+slope, constants baked from the same uniforms the GLSL reads
  const swell = (p: N, calm: N) => {
    let r: N = vec3(0);
    (uniforms.uSwell.value as THREE.Vector4[]).forEach((s, i) => {
      const w = (uniforms.uOmega.value as THREE.Vector3).getComponent(i);
      const ph = float(s.z).mul(dot(vec2(s.x, s.y), p)).sub(uTime.mul(w));
      r = r.add(vec3(sin(ph).mul(s.w), cos(ph).mul(s.w * s.z * s.x), cos(ph).mul(s.w * s.z * s.y)));
    });
    return r.mul(calm);
  };
  const wp0 = modelWorldMatrix.mul(vec4((positionLocal as N).xyz, 1)).xyz;
  const vDepth = seaDepth(wp0.xz).toVarying('vDepth');
  const dist0 = length(cameraPosition.xz.sub(wp0.xz));
  const calm = smoothstep(0.3, 5.0, vDepth).mul(float(1).sub(smoothstep(350, 900, dist0)));
  const s = swell(wp0.xz, calm);
  const vSlope = s.yz.toVarying('vSlope') as N;

  const p = (positionWorld as N).xz;
  const depth = seaDepth(p);
  const wave = (dx: number, dz: number, f: number, sp: number, a: number) => {
    const d = normalize(vec2(dx, dz));
    return d.mul(cos(dot(p, d).mul(f).add(uTime.mul(sp))).mul(a * f));
  };
  const dist = length(cameraPosition.sub(positionWorld as N));
  let g: N = wave(1, 0.3, 0.21, 1.1, 0.06).add(wave(-0.4, 1, 0.37, 1.6, 0.035))
    .add(wave(0.8, -0.7, 0.83, 2.3, 0.018)).add(wave(-0.9, -0.2, 1.71, 3.1, 0.008))
    .add(wave(0.2, 0.9, 3.3, 4.2, 0.004));
  g = g.mul(float(1).div(float(1).add(dist.div(250)))).add(vSlope);
  const n = normalize(vec3(g.x.negate(), 1, g.y.negate()));
  const v = normalize(cameraPosition.sub(positionWorld as N));
  const dark = mix(float(1), float(0.06), uNight);
  // underside (Snell window)
  const up = clamp(v.y.negate(), 0, 1);
  const belowCol = mix(vec3(0.03, 0.2, 0.25).mul(dark), uSky.mul(1.15), smoothstep(0.62, 0.86, up));
  // surface
  const fres = float(0.02).add(float(0.98).mul(pow(float(1).sub(max(dot(n, v), 0)), 5)));
  const h = normalize(v.add(uSun));
  const spec = pow(max(dot(n, h), 0), 380).mul(6).mul(uSpec);
  let body: N = mix(uLagoon, uShallow, smoothstep(0.35, 2.2, depth));
  body = mix(body, uDeep, smoothstep(2.2, 8.0, depth));
  const harbour = zone(harbourTex, uniforms.uHarbourBox.value, p);
  const salt = zone(saltTex, uniforms.uSaltBox.value, p);
  body = mix(body, uHarbour, harbour.mul(0.82));
  body = mix(body, uSalt, salt.mul(0.9)).mul(dark);
  let col: N = mix(body, uSky, fres.mul(0.7)).add(vec3(1.0, 0.95, 0.85).mul(spec));
  let alpha: N = clamp(float(0.48).add(fres.mul(0.9)).add(spec), 0, 0.97);
  alpha = alpha.mul(mix(float(0.82), float(1), smoothstep(0.2, 3.0, depth)));
  alpha = mix(alpha, float(0.94), smoothstep(2.5, 7.0, depth));
  alpha = mix(alpha, float(1), smoothstep(250, 1400, dist));
  alpha = max(alpha, harbour.mul(0.93));
  alpha = mix(alpha, float(0.94), salt);
  const hash = (q: N) => fract(sin(dot(q, vec2(127.1, 311.7))).mul(43758.5453));
  const noise = (q: N) => {
    const i = floor(q) as N; const f0 = fract(q) as N; const f = f0.mul(f0).mul(float(3).sub(f0.mul(2))) as N;
    return mix(mix(hash(i), hash(i.add(vec2(1, 0))), f.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x), f.y);
  };
  const shore = float(1).sub(smoothstep(0.05, 0.55, depth));
  const crest = smoothstep(0.08, 0.16, vSlope.dot(vSlope)).mul(0.35);
  const pattern = noise(p.mul(1.3).add(vec2(uTime.mul(0.35), uTime.mul(-0.2)))).mul(0.6)
    .add(noise(p.mul(4.1).sub(uTime.mul(0.5))).mul(0.4));
  let foam: N = clamp(shore.mul(float(0.55).add(sin(uTime.mul(1.4).sub(depth.mul(9))).mul(0.6)))
    .add(crest).mul(smoothstep(0.35, 0.75, pattern)), 0, 1);
  foam = foam.mul(float(1).sub(salt.mul(0.85))).mul(float(1).sub(smoothstep(150, 400, dist)));
  col = mix(col, vec3(0.93, 0.96, 0.97).mul(mix(float(1), float(0.15), uNight)), foam.mul(0.85));
  alpha = max(alpha, foam.mul(0.9));

  const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
  mat.positionNode = (positionLocal as N).add(vec3(0, s.x, 0));
  mat.colorNode = vec4((frontFacing as N).select(col, belowCol), (frontFacing as N).select(alpha, float(0.96)));
  return mat;
}

export function nodeMaterialFactory(name: string, args?: unknown): THREE.Material | undefined {
  switch (name) {
    case 'sand-prints': return sandPrints();
    case 'sand-grains': return sandGrains();
    case 'car-skid': return carSkid();
    case 'car-particles': return carParticles(!!(args as { additive?: boolean } | undefined)?.additive);
    case 'water': return water((args as { uniforms: Record<string, { value: any }> }).uniforms);
    default: return simpleNodeMaterial(name, args) ?? complexNodeMaterial(name, args);
  }
}

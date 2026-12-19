import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Break, Continue, Fn, If, Loop, abs, atan, attribute, cameraPosition, clamp, exp, faceDirection,
  float, floor, fract, fwidth, int, length, max, min, mix, mod, normalView, normalWorld, positionView,
  positionWorld, pow, screenCoordinate, sign, sin, smoothstep, step, struct, texture, uniform,
  uniformArray, uv, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';

// TSL equivalents of the complex GLSL-patched MeshStandardMaterials (issue #194):
// buildings, hero paving, details walls, terrain paint, detailed + far terrain.
// Call sites keep their GLSL material for the default WebGL renderer and ask the
// backend registry (backend.ts) for these by name; see webgpu-materials.ts.
//
// Shape shared by every family here: one surface Fn computes colour, roughness,
// emissive, alpha and the relief height/strength, returned as a struct and held
// in a single Var. NodeMaterial builds maskNode first, then colorNode, then
// roughness (setupVariants), then lighting/normal, then emissive, so the Var is
// defined by colorNode and every later node just reads a member of it; the
// surface is never computed twice in the main pass. Discards live in a separate
// cheap mask Fn (also assigned, freshly built, to maskShadowNode), so the shadow
// pass does not need the surface for its mask — though it still reads
// colorNode.a, which pulls the surface into the depth shader for casters.
//
// WGSL only allows textureSample and derivatives in uniform control flow, so
// every sample that GLSL took inside a kind branch is taken here either hoisted
// above the branch chain (terrain map/mask/lights, bias samples, paint weights)
// or with explicit gradients precomputed before the chain (.grad(gx, gy)).
// Derivatives of the relief height are taken in normalNode, after the chain.
type N = any;
type Holder<T> = { value: T };

const Surface = struct(
  { color: 'vec3', roughness: 'float', emissive: 'vec3', alpha: 'float', height: 'float', strength: 'float' },
  'ComplexSurface',
);
const surf = (color: N, roughness: N, emissive: N = vec3(0), alpha: N = float(1), height: N = float(0), strength: N = float(0)): N =>
  Surface(color, roughness, emissive, alpha, height, strength);

/** smoothstep with GLSL's reversed-edge uses made explicit (WGSL leaves edge0 >= edge1 undefined). */
const ss = (a: number, b: number, x: N): N => (a < b ? smoothstep(a, b, x) : float(1).sub(smoothstep(b, a, x)));

const dot3 = (a: N, b: N): N => a.x.mul(b.x).add(a.y.mul(b.y)).add(a.z.mul(b.z));
/** The .1031 hash of buildings.ts/props.ts/details.ts/terrain.ts (hash12/ph/dh/th), kept distinct from hashB. */
const hashA = (p: N): N => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  p3.addAssign(dot3(p3, vec3(p3.y, p3.z, p3.x).add(33.33)));
  return fract(p3.x.add(p3.y).mul(p3.z));
};
const noiseA = (p: N): N => {
  const i = floor(p), f0 = fract(p);
  const f = f0.mul(f0).mul(vec2(3).sub(f0.mul(2)));
  return mix(
    mix(hashA(i), hashA(i.add(vec2(1, 0))), f.x),
    mix(hashA(i.add(vec2(0, 1))), hashA(i.add(vec2(1, 1))), f.x),
    f.y,
  );
};
/** The sin hash of terrainpaint.ts (phash), kept distinct from hashA. */
const hashB = (p: N): N => fract(sin(p.x.mul(127.1).add(p.y.mul(311.7))).mul(43758.5453));
const noiseB = (p: N): N => {
  const i = floor(p), f0 = fract(p);
  const f = f0.mul(f0).mul(vec2(3).sub(f0.mul(2)));
  return mix(
    mix(hashB(i), hashB(i.add(vec2(1, 0))), f.x),
    mix(hashB(i.add(vec2(0, 1))), hashB(i.add(vec2(1, 1))), f.x),
    f.y,
  );
};
const fbmB = (p: N): N => noiseB(p).mul(0.55).add(noiseB(p.mul(2.13)).mul(0.3)).add(noiseB(p.mul(4.7)).mul(0.15));

/** relief.ts reliefNormal: perturbNormalArb over the surface height, view space. */
function reliefNormal(height: N, strength: N, relief: Holder<number>): N {
  const uRelief = (uniform as N)(1).onRenderUpdate(() => relief.value);
  const dH = vec2(height.dFdx(), height.dFdy()).mul(strength).mul(uRelief);
  const sx = (positionView as N).dFdx().normalize();
  const sy = (positionView as N).dFdy().normalize();
  const n = normalView as N;
  const r1 = sy.cross(n), r2 = n.cross(sx);
  const det = sx.dot(r1).mul(faceDirection as N);
  const grad = sign(det).mul(dH.x.mul(r1).add(dH.y.mul(r2)));
  return abs(det).mul(n).sub(grad).normalize();
}

/** A scalar uniform kept in sync with the { value } holder the GLSL material reads. */
const liveFloat = (holder: Holder<number>): N => (uniform as N)(holder.value).onRenderUpdate(() => holder.value);

/**
 * A texture sample whose texture follows a { value } holder (the paving photos:
 * a 1x1 average-colour placeholder until the KTX2 copy arrives, then that copy).
 * The swap changes sampler-relevant properties (wrap, anisotropy, mips, flipY),
 * so the material is rebuilt when it happens; the placeholder is first aligned
 * to the arriving texture's wrap/anisotropy so only one rebuild is needed.
 */
function liveSample(holder: Holder<THREE.Texture>, mat: THREE.Material, uvNode: N, grad?: [N, N]): N {
  const stand = holder.value as THREE.Texture & { image?: { width?: number } };
  if (stand?.image?.width === 1) {
    stand.wrapS = stand.wrapT = THREE.RepeatWrapping;
    stand.anisotropy = 16;
  }
  let node: N = texture(holder.value as N, uvNode);
  if (grad) node = node.grad(grad[0], grad[1]);
  node.onRenderUpdate(() => {
    if (node.value !== holder.value) {
      node.value = holder.value;
      mat.needsUpdate = true;
    }
  });
  return node;
}

/** Point-in-rings test over the shared cut uniforms (cuts.ts / details.ts zones):
 *  float-encoded ring ends, counts read live from the same holders GLSL uses. */
function inRings(count: Holder<number>, ends: Holder<number[]>, pts: Holder<THREE.Vector2[]>, maxRings: number, maxPts: number): N {
  const uN = liveFloat(count);
  const uEnd = uniformArray(ends.value, 'float') as N;
  const uPts = uniformArray(pts.value, 'vec2') as N;
  return Fn(([p]: N[]) => {
    const start = int(0).toVar();
    const found = float(0).toVar();
    Loop(maxRings, ({ i }: N) => {
      If(float(i).greaterThanEqual(uN), () => { Break(); });
      const end = uEnd.element(i);
      const inside = float(0).toVar();
      Loop(maxPts, ({ i: j }: N) => {
        If(j.lessThan(start), () => { Continue(); });
        If(float(j).greaterThanEqual(end), () => { Break(); });
        const a = uPts.element(j);
        const b = uPts.element(float(j).add(1).lessThan(end).select(j.add(1), start));
        If(a.y.greaterThan(p.y).notEqual(b.y.greaterThan(p.y))
          .and(p.x.lessThan(b.x.sub(a.x).mul(p.y.sub(a.y)).div(b.y.sub(a.y)).add(a.x))),
        () => { inside.assign(float(1).sub(inside)); });
      });
      If(inside.greaterThan(0.5), () => { found.assign(1); Break(); });
      start.assign(int(end));
    });
    return found.greaterThan(0.5);
  });
}

export interface QuayCuts { uQuayN: Holder<number>; uQuaySeg: Holder<THREE.Vector4[]> }

/** Quay-edge terrain flap test over the shared quay uniforms (cuts.ts quayFlap, #357):
 *  seaward of a quay segment, above the waterline, within 3 m of the edge. */
function quayFlapNode(quays: QuayCuts): N {
  const uN = liveFloat(quays.uQuayN);
  const uSeg = uniformArray(quays.uQuaySeg.value, 'vec4') as N;
  return Fn(([p]: N[]) => {
    const found = float(0).toVar();
    If(p.y.greaterThan(-0.05), () => {
      Loop(16, ({ i }: N) => {
        If(float(i).greaterThanEqual(uN), () => { Break(); });
        const a = uSeg.element(i).xy;
        const e = uSeg.element(i).zw.sub(a);
        const d = p.xz.sub(a);
        const cross = e.x.mul(d.y).sub(e.y.mul(d.x));
        const u = d.dot(e).div(max(e.dot(e), 1e-9));
        If(cross.lessThan(0).and(u.greaterThanEqual(-0.02)).and(u.lessThanEqual(1.02))
          .and(length(d.sub(e.mul(u))).lessThan(3.0)),
        () => { found.assign(1); Break(); });
      });
    });
    return found.greaterThan(0.5);
  });
}

interface FinishOpts {
  mask?: () => N;
  relief?: Holder<number>;
}

/** Wire a surface Var into a standard node material (see the emission order note above). */
function finish(mat: N, surfaceFn: N, opts: FinishOpts = {}): THREE.Material {
  const s = surfaceFn().toVar('complexSurface');
  if (opts.mask) {
    mat.maskNode = opts.mask();
    mat.maskShadowNode = opts.mask();
  }
  mat.colorNode = vec4(s.get('color'), s.get('alpha'));
  mat.roughnessNode = s.get('roughness');
  mat.emissiveNode = s.get('emissive');
  if (opts.relief) mat.normalNode = reliefNormal(s.get('height'), s.get('strength'), opts.relief);
  return mat as THREE.Material;
}

const vcPow = (): N => pow((vertexColor() as N).rgb, vec3(2.2));

// ----------------------------------------------------------------------------- buildings

interface BuildingsArgs { night: Holder<number>; plaster: () => THREE.Texture; relief: Holder<number> }

function buildings(args: BuildingsArgs): THREE.Material {
  const uNight = liveFloat(args.night);
  const plasterTex = args.plaster();
  const surface = Fn(() => {
    const vc = vertexColor() as N;
    const wall = uv() as N;
    const edge = attribute('uv1', 'vec2') as N;
    const kind = vc.a;
    const wp = positionWorld as N;
    // the plaster photo is sampled inside a conditional: explicit gradients, taken before it
    const puv = wall.div(0.6);
    const pgx = puv.dFdx().toVar('plasterGx');
    const pgy = puv.dFdy().toVar('plasterGy');
    const col = vcPow().toVar();
    const emissive = vec3(0).toVar();
    const wallRough = float(0).toVar();
    const bH = float(0).toVar();
    const bK = float(0).toVar();
    const kindCode = kind.mul(255);
    const near = (code: number) => abs(kindCode.sub(code)).lessThan(3);
    const ashlar = near(230).or(near(196)).or(near(162)).or(near(103));
    const baseCode = ashlar.select(kindCode.add(25), kindCode);
    const commercial = abs(baseCode.sub(221)).lessThan(3);
    const backSide = abs(baseCode.sub(187)).lessThan(3);
    const frontSide = baseCode.greaterThan(240).or(commercial);
    const dist = length(wp.sub(cameraPosition as N));
    If(ashlar, () => {
      const course = floor(wall.y.div(0.42));
      const along = wall.x.add(hashA(vec2(course, 3)).mul(1.3));
      const blockLen = float(0.75).add(hashA(vec2(course, 7)).mul(0.45));
      const bi = floor(along.div(blockLen));
      const fx = fract(along.div(blockLen)), fy = fract(wall.y.div(0.42));
      const joint = ss(0, 0.035, min(fx, float(1).sub(fx)).mul(blockLen))
        .mul(ss(0, 0.05, min(fy, float(1).sub(fy)).mul(0.42)));
      const tone = float(0.82).add(hashA(vec2(bi, course)).mul(0.3)).add(hashA(floor(wall.mul(23))).mul(0.06));
      col.mulAssign(tone.mul(mix(0.55, 1, joint)));
      bH.assign(joint.mul(0.8));
      bK.assign(float(2).mul(float(1).sub(ss(30, 90, dist))));
    });
    If(kind.greaterThan(0.25).and(ashlar.not()).and(hashA(vec2(edge.y.mul(13.1), 0.7)).lessThan(0.5)), () => {
      const rel = clamp(float(1).add(texture(plasterTex as N, puv).grad(pgx, pgy).r.sub(0.87).mul(3.2)), 0.55, 1.25);
      const far = ss(40, 110, dist);
      col.mulAssign(mix(rel, float(1), far));
      bH.assign(rel.mul(0.5));
      bK.assign(float(1).sub(ss(20, 60, dist)));
    });
    If(kind.greaterThan(0.25), () => {
      col.mulAssign(mix(0.78, 1, ss(0, 0.9, wall.y)));
      col.mulAssign(float(0.96).add(hashA(floor(vec2(wall.x.mul(2), 0).add(wp.xz))).mul(0.04)));
    });
    If(frontSide.or(backSide), () => {
      const L = edge.x, eave = edge.y;
      const cellW = 3.1, floorH = 3.0;
      const n = floor(L.div(cellW));
      If(n.greaterThanEqual(1), () => {
        const off = L.sub(n.mul(cellW)).mul(0.5);
        const u = wall.x.sub(off);
        const v = wall.y;
        If(u.greaterThan(0).and(u.lessThan(n.mul(cellW))).and(v.greaterThan(0)).and(v.lessThan(eave.sub(0.5))), () => {
          const cellI = floor(u.div(cellW));
          const cx = fract(u.div(cellW));
          const fl = floor(v.div(floorH));
          const fy = fract(v.div(floorH));
          const cellId = vec2(cellI, fl).add(floor(wp.xz.mul(0.05)));
          const rnd = hashA(cellId.add(edge.mul(7)));
          const ground = fl.lessThan(0.5);
          const bh = hashA(floor(wp.xz.div(9)).add(vec2(eave, eave)));
          const shutter = bh.lessThan(0.62).select(vec3(0.16, 0.33, 0.22),
            bh.lessThan(0.82).select(vec3(0.33, 0.22, 0.14), vec3(0.28, 0.36, 0.42)));
          const doorCell = ground.and(frontSide).and(commercial.not()).and(cellI.equal(floor(n.mul(0.5))));
          const white = vec3(0.93, 0.91, 0.86);
          If(commercial.and(ground), () => {
            const band = bh.lessThan(0.3).select(vec3(0.45, 0.16, 0.13),
              bh.lessThan(0.55).select(vec3(0.13, 0.32, 0.30),
                bh.lessThan(0.8).select(vec3(0.85, 0.78, 0.62), vec3(0.16, 0.30, 0.20))));
            If(fy.greaterThan(0.64).and(fy.lessThan(0.88)).and(cx.greaterThan(0.04)).and(cx.lessThan(0.96)), () => {
              col.assign(band.mul(float(0.92).add(step(0.5, fract(fy.mul(9))).mul(0.08))));
            }).ElseIf(fy.greaterThan(0.02).and(fy.lessThan(0.60)).and(cx.greaterThan(0.07)).and(cx.lessThan(0.93)), () => {
              const mullion = min(min(abs(cx.sub(0.07)), abs(cx.sub(0.93))), min(abs(cx.sub(0.36)), abs(cx.sub(0.64)))).lessThan(0.016)
                .or(fy.lessThan(0.05)).or(fy.greaterThan(0.57));
              const shopDoor = cellI.equal(floor(n.mul(0.5))).and(cx.greaterThan(0.36)).and(cx.lessThan(0.64));
              col.assign(mullion.select(vec3(0.10, 0.11, 0.11),
                mix(vec3(0.07, 0.10, 0.12), vec3(0.24, 0.30, 0.34), fy).mul(shopDoor.select(float(0.75), float(1)))));
              wallRough.assign(-0.6);
              emissive.addAssign(vec3(1.0, 0.74, 0.45).mul(0.35).mul(uNight)
                .mul(step(0.016, min(abs(cx.sub(0.36)), abs(cx.sub(0.64))))));
            }).ElseIf(fy.greaterThanEqual(0.60).and(fy.lessThanEqual(0.64)).and(cx.greaterThan(0.04)).and(cx.lessThan(0.96)), () => {
              col.assign(mix(col, white, 0.7));
            });
          }).ElseIf(doorCell, () => {
            If(cx.greaterThan(0.36).and(cx.lessThan(0.64)).and(fy.greaterThan(0.01)).and(fy.lessThan(0.80)), () => {
              const plank = step(0.5, fract(cx.mul(9)));
              col.assign(shutter.mul(float(0.72).add(plank.mul(0.10))));
              If(fy.greaterThan(0.70), () => { col.mulAssign(0.8); });
            }).ElseIf(cx.greaterThan(0.325).and(cx.lessThan(0.675)).and(fy.greaterThan(0)).and(fy.lessThan(0.84)), () => {
              col.assign(mix(col, white, 0.85));
            });
          }).ElseIf(backSide.not().or(mod(cellI, 2).lessThan(0.5)), () => {
            const x0 = backSide.select(float(0.40), float(0.34));
            const x1 = backSide.select(float(0.60), float(0.66));
            const y0 = ground.select(backSide.select(float(0.42), float(0.28)), float(0.30));
            const y1 = ground.select(backSide.select(float(0.75), float(0.80)), float(0.82));
            const inWin = cx.greaterThan(x0).and(cx.lessThan(x1)).and(fy.greaterThan(y0)).and(fy.lessThan(y1));
            const frame = cx.greaterThan(x0.sub(0.035)).and(cx.lessThan(x1.add(0.035)))
              .and(fy.greaterThan(y0.sub(0.04))).and(fy.lessThan(y1.add(0.04)));
            const shutL = cx.greaterThan(x0.sub(0.16)).and(cx.lessThanEqual(x0.sub(0.035)))
              .and(fy.greaterThan(y0)).and(fy.lessThan(y1));
            const shutR = cx.greaterThanEqual(x1.add(0.035)).and(cx.lessThan(x1.add(0.16)))
              .and(fy.greaterThan(y0)).and(fy.lessThan(y1));
            const closed = rnd.lessThan(backSide.select(float(0.5), float(0.35)));
            If(inWin, () => {
              If(closed, () => {
                const slat = step(0.5, fract(fy.mul(22)));
                col.assign(shutter.mul(float(0.85).add(slat.mul(0.15))));
              }).Else(() => {
                col.assign(mix(vec3(0.05, 0.07, 0.09), vec3(0.18, 0.22, 0.26), fy));
                wallRough.assign(-0.6);
                const on = hashA(cellId.mul(1.7).add(3.1));
                If(on.lessThan(ground.select(float(0.55), float(0.38))), () => {
                  const lamp = hashA(cellId.add(9.2)).lessThan(0.85)
                    .select(vec3(1.0, 0.72, 0.42), vec3(0.7, 0.8, 1.0));
                  emissive.addAssign(lamp.mul(lamp).mul(float(0.6).add(fy.mul(0.5))).mul(0.55).mul(uNight));
                });
              });
            }).ElseIf(frame, () => {
              col.assign(mix(col, white, 0.85));
            }).ElseIf(shutL.or(shutR).and(closed.not()).and(backSide.not()), () => {
              col.assign(shutter.mul(float(0.85).add(step(0.5, fract(fy.mul(22))).mul(0.15))));
            });
          });
          If(ground.not().and(fy.lessThan(0.06)), () => { col.mulAssign(0.92); });
        });
      });
    });
    return surf(col, clamp(float(0.88).add(wallRough), 0.15, 1), emissive, float(1), bH, bK);
  });
  const mat = new MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  return finish(mat, surface, { relief: args.relief });
}

// ----------------------------------------------------------------------------- paving

export interface PavingCuts {
  uPavCutN: Holder<number>; uPavCutEnd: Holder<number[]>; uPavCut: Holder<THREE.Vector2[]>;
}
interface PavingArgs {
  textures: Record<string, Holder<THREE.Texture>>;
  cuts: PavingCuts;
  relief: Holder<number>;
}

function paving(args: PavingArgs): THREE.Material {
  const mat = new MeshStandardNodeMaterial({
    roughness: 0.85, metalness: 0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const tex = args.textures;
  // discards: model paving cuts, and the off half of a zebra stripe (kind range
  // as reached in the GLSL chain: after basalt, before steel, grate excepted)
  const mask = (): N => Fn(() => {
    const p = uv() as N;
    const k = (vertexColor() as N).a;
    const inCuts = inRings(args.cuts.uPavCutN, args.cuts.uPavCutEnd, args.cuts.uPavCut, 8, 96);
    const zebra = k.greaterThan(0.35).and(k.lessThanEqual(0.43))
      .and(abs(k.sub(0.3608)).greaterThanEqual(0.002))
      .and(fract(p.x).greaterThan(0.5));
    return inCuts((positionWorld as N).xz).not().and(zebra.not());
  })();
  const surface = Fn(() => {
    const vc = vertexColor() as N;
    const p = uv() as N;
    const k = vc.a;
    const wp = positionWorld as N;
    const gAA = max(fwidth(p.x), fwidth(p.y)).toVar('pavingAA');
    const across = (v: N, w: number): N => clamp(float(1).sub(abs(mod(v.div(w), 2).sub(1))), 0.004, 0.996);
    // every photo is sampled inside a kind branch: its uv and explicit gradients
    // are worked out here, in uniform control flow, before the chain
    const photo = (name: string, t: N): N => {
      const gx = t.dFdx().toVar();
      const gy = t.dFdy().toVar();
      return liveSample(tex[name], mat, t, [gx, gy]);
    };
    const ciottoli = photo('ciottoli', vec2(p.x.div(2.08), float(1).sub(across(p.y, 2.27))));
    const lastre = photo('lastre', vec2(p.x.div(2.98), across(p.y, 1.267)));
    const fascia = photo('fascia', vec2(p.x.div(4.28), float(1).sub(across(p.y, 0.21))));
    const grata = photo('grata', vec2(p.x.div(1.1), float(1).sub(across(p.y, 0.665))));
    const marciapiede = photo('marciapiede', vec2(p.x.div(1.1),
      float(1).sub(clamp(float(1).sub(abs(mod(p.y, 2).sub(1))), 0.002, 0.998))));
    const cordolo = photo('cordolo', vec2(p.x.div(1.8),
      float(1).sub(clamp(float(1).sub(abs(mod(p.y.div(0.15), 2).sub(1))), 0.01, 0.99))));
    const porfido = photo('porfido', p.div(0.85));
    const asfalto = photo('asfalto', p.div(3));
    const lamieraR = photo('lamieraR', p.div(vec2(2.4, 1.2)));
    const lamieraG = photo('lamieraG', p.add(vec2(0.7, 0.3)).div(vec2(2.4, 1.2)));
    const graniglia = photo('graniglia', p.div(1.2));
    const joints = (f: N, size: N, w: number): N => {
      const d = min(f, vec2(1).sub(f)).mul(size);
      const m = smoothstep(float(0), float(w).add(gAA), min(d.x, d.y));
      return mix(m, float(1).sub(float(0.5 * w).div(max(gAA, w))), ss(w, 3 * w, gAA));
    };
    const dist = length(wp.sub(cameraPosition as N));
    const fine = float(1).sub(ss(30, 120, dist));
    const col = vcPow().toVar();
    const tone = float(1).toVar();
    const j = float(1).toVar();
    const mortar = vec3(0).toVar();
    const gPhoto = float(-1).toVar();
    const kindIs = (code: number) => abs(k.sub(code)).lessThan(0.002);
    const photoCol = (sample: N, ref: N, photoRef: number) => {
      col.assign(sample.rgb.mul(col.div(ref)));
      gPhoto.assign(sample.rgb.x.mul(0.3).add(sample.rgb.y.mul(0.59)).add(sample.rgb.z.mul(0.11)).div(photoRef));
    };
    If(kindIs(0.1333), () => {          // river cobbles in mortar
      photoCol(ciottoli, vec3(0.2195), 0.2195);
    }).ElseIf(kindIs(0.1804), () => {    // grey stone slabs
      photoCol(lastre, vec3(0.2195), 0.2195);
    }).ElseIf(kindIs(0.1961), () => {    // granite band
      photoCol(fascia, vec3(0.2195), 0.2195);
    }).ElseIf(kindIs(0.3608), () => {    // steel drain grate
      photoCol(grata, vec3(0.2195), 0.2195);
    }).ElseIf(kindIs(0.2588), () => {    // old-town pavement, porphyry setts photo
      col.assign(marciapiede.rgb.mul(col.div(vec3(0.2801, 0.2632, 0.2428))));
      gPhoto.assign(marciapiede.rgb.x.mul(0.3).add(marciapiede.rgb.y.mul(0.59)).add(marciapiede.rgb.z.mul(0.11)).div(0.265));
    }).ElseIf(kindIs(0.2745), () => {    // granite kerb strip
      col.assign(cordolo.rgb.mul(col.div(vec3(0.2801, 0.2632, 0.2428))));
      gPhoto.assign(cordolo.rgb.x.mul(0.3).add(cordolo.rgb.y.mul(0.59)).add(cordolo.rgb.z.mul(0.11)).div(0.265));
    }).ElseIf(kindIs(0.102), () => {     // sanpietrini in fan arcs
      const c = p.div(1.6), ci = floor(c);
      const cf = fract(c).sub(vec2(0.5, 0)).mul(1.6);
      const r = length(cf.add(vec2(0, 0.3)));
      const ring = r.div(0.1);
      const q = vec2(atan(cf.x, cf.y.add(0.3)).mul(r).div(0.1).add(mod(floor(ring), 2).mul(0.5)), ring);
      const id = floor(q).add(ci.mul(17));
      const jit = vec2(hashA(id.add(1.7)), hashA(id.add(5.3))).sub(0.5);
      const hs = float(0.43).sub(hashA(id.add(9.1)).mul(0.06));
      const dd = abs(fract(q).sub(0.5).sub(jit.mul(0.08))).sub(hs.sub(0.14));
      const sd = length(max(dd, vec2(0))).add(min(max(dd.x, dd.y), 0)).sub(0.14).mul(0.1);
      j.assign(smoothstep(float(0), float(0.003).add(gAA), sd.negate()));
      tone.assign(float(0.7).add(hashA(id).mul(0.45)).add(hashA(floor(p.mul(120))).sub(0.5).mul(0.08).mul(fine)));
      col.mulAssign(mix(vec3(1), vec3(1.1, 0.95, 0.9), step(0.65, hashA(id.add(2.2)))));
      mortar.assign(vec3(0.64, 0.62, 0.57));
    }).ElseIf(k.greaterThan(0.95), () => {   // granite squares
      const q = p.div(0.5);
      j.assign(joints(fract(q), vec2(0.5), 0.008));
      const speck = hashA(floor(p.mul(140))).mul(fine);
      tone.assign(float(0.9).add(hashA(floor(q)).mul(0.12)).add(speck.sub(0.5).mul(0.18)).add(noiseA(p.mul(3)).mul(0.04)));
      const b: N = abs(fract(p.div(6).add(0.5)).sub(0.5)).mul(6);
      If(min(b.x, b.y).lessThan(0.06), () => { col.mulAssign(0.45); j.assign(1); });
    }).ElseIf(k.greaterThan(0.86), () => {   // porphyry setts photo
      col.assign(porfido.rgb.mul(col.div(vec3(0.2801, 0.2632, 0.2428))));
      gPhoto.assign(porfido.rgb.x.mul(0.3).add(porfido.rgb.y.mul(0.59)).add(porfido.rgb.z.mul(0.11)).div(0.265));
    }).ElseIf(k.greaterThan(0.72), () => {   // cubetti
      const q0 = p.div(0.1);
      const q = vec2(q0.x.add(hashA(vec2(floor(q0.y), 4)).mul(0.5)).add(sin(q0.y.mul(0.7)).mul(0.06)), q0.y);
      j.assign(joints(fract(q), vec2(0.1), 0.011));
      tone.assign(float(0.78).add(hashA(floor(q)).mul(0.38)).add(hashA(floor(p.mul(120))).sub(0.5).mul(0.08).mul(fine)));
      mortar.assign(vec3(0.6, 0.58, 0.54));
      const band = abs(fract(p.y.div(2.6)).sub(0.5)).mul(2.6);
      If(band.lessThan(0.2), () => {
        col.assign(vec3(0.12, 0.12, 0.12));
        mortar.assign(vec3(0));
        tone.assign(float(0.9).add(hashA(floor(p.div(vec2(0.45, 0.4)))).mul(0.2)));
        j.assign(joints(fract(p.div(vec2(0.45, 0.4))), vec2(0.45, 0.4), 0.01));
      });
    }).ElseIf(k.greaterThan(0.6), () => {    // gravel
      tone.assign(float(0.85).add(hashA(floor(p.mul(60))).mul(0.25).mul(fine)).add(noiseA(p.mul(3)).mul(0.1)));
    }).ElseIf(k.greaterThan(0.57), () => {   // asphalt photo
      col.assign(asfalto.rgb.mul(col.div(vec3(0.47, 0.47, 0.46))));
      gPhoto.assign(asfalto.rgb.x.mul(0.3).add(asfalto.rgb.y.mul(0.59)).add(asfalto.rgb.z.mul(0.11)).div(0.47));
      tone.assign(float(0.94).add(noiseA(p.mul(0.35)).mul(0.08)));
      tone.mulAssign(float(1).sub(ss(0.6, 0.82, noiseA(p.mul(0.45).add(13))).mul(0.3)));
      const crack = float(1).sub(smoothstep(float(0), float(0.01).add(gAA), abs(noiseA(p.mul(0.8).add(5)).sub(0.5))))
        .mul(step(0.6, noiseA(p.mul(0.15).add(3)))).mul(fine);
      tone.mulAssign(float(1).sub(crack.mul(0.5)));
      j.assign(float(1).sub(crack));
    }).ElseIf(k.greaterThan(0.5), () => {    // concrete
      const f = fract(p.div(4));
      const crack = float(1).sub(smoothstep(float(0), float(0.008).add(gAA), abs(noiseA(p.mul(0.9).add(2)).sub(0.5))))
        .mul(step(0.62, noiseA(p.mul(0.2).add(8)))).mul(fine);
      j.assign(min(joints(f, vec2(4), 0.02), float(1).sub(crack)));
      tone.assign(float(0.9).add(noiseA(p.mul(0.7)).mul(0.12)).add(noiseA(p.mul(11)).mul(0.05).mul(fine))
        .mul(float(1).sub(ss(0.62, 0.85, noiseA(p.mul(0.5).add(21))).mul(0.18))));
    }).ElseIf(k.greaterThan(0.43), () => {   // basalt slabs
      const q0 = p.div(vec2(0.5, 0.3));
      const q = vec2(q0.x.add(hashA(vec2(floor(q0.y), 9)).mul(0.5)), q0.y);
      j.assign(joints(fract(q), vec2(0.5, 0.3), 0.01));
      tone.assign(float(0.85).add(hashA(floor(q)).mul(0.25)).add(hashA(floor(p.mul(80))).sub(0.5).mul(0.08).mul(fine)));
    }).ElseIf(k.greaterThan(0.35), () => {   // zebra (the off half is discarded in the mask)
      tone.assign(float(0.95).add(noiseA(p.mul(6)).mul(0.05)));
    }).ElseIf(k.greaterThan(0.325), () => {  // ferry ramp steel plate: rust dominant and dark, warm tint,
      // grey worn steel only in patches (owner 2026-12-18: "Non si vede la lastra di ferro"), seams both ways
      col.assign(mix(lamieraR.rgb, lamieraG.rgb, ss(0.55, 0.85, noiseA(p.mul(0.3))).mul(0.45))
        .mul(vec3(1.1, 0.65, 0.45)));
      gPhoto.assign(col.x.mul(0.3).add(col.y.mul(0.59)).add(col.z.mul(0.11)).div(0.16));
      const sq = abs(fract(p.div(vec2(2.4, 1.2)).add(0.5)).sub(0.5)).mul(vec2(2.4, 1.2));
      If(min(sq.x, sq.y).lessThan(0.018), () => { col.mulAssign(0.45); });
    }).ElseIf(k.greaterThan(0.28), () => {   // grass
      tone.assign(float(0.75).add(noiseA(p.mul(2.5)).mul(0.35)).add(hashA(floor(p.mul(40))).mul(0.2).mul(fine)));
    }).ElseIf(k.greaterThan(0.13), () => {   // terrazzo photo
      col.assign(graniglia.rgb.mul(col.div(vec3(0.604, 0.434, 0.381))));
      gPhoto.assign(graniglia.rgb.x.mul(0.3).add(graniglia.rgb.y.mul(0.59)).add(graniglia.rgb.z.mul(0.11)).div(0.48));
    }).ElseIf(k.lessThan(0.06), () => {      // cobbles
      const q = p.div(0.13);
      const ci = floor(q), cf = fract(q);
      const dmin = float(9).toVar();
      const id = float(0).toVar();
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
        const o = vec2(xx, yy);
        const c = o.add(0.2).add(vec2(hashA(ci.add(o)), hashA(ci.add(o).add(7.3))).mul(0.6));
        const d = length(cf.sub(c));
        If(d.lessThan(dmin), () => { dmin.assign(d); id.assign(hashA(ci.add(o).add(3.1))); });
      }
      j.assign(mix(float(1), ss(0.38, 0.3, dmin), fine));
      tone.assign(float(0.55).add(id.mul(0.45)).add(float(1).sub(dmin).mul(0.1)));
      mortar.assign(vec3(0.5, 0.48, 0.45));
    }).Else(() => {                          // porphyry cubetti in fan arcs
      const c = p.div(1.8), ci = floor(c);
      const cf = fract(c).sub(vec2(0.5, 0)).mul(1.8);
      const r = length(cf.add(vec2(0, 0.25)));
      const ring = r.div(0.095);
      const ang = atan(cf.x, cf.y.add(0.25)).mul(r).div(0.095);
      const q = vec2(ang.add(mod(floor(ring), 2).mul(0.5)), ring);
      j.assign(joints(fract(q), vec2(0.095), 0.016));
      tone.assign(float(0.75).add(hashA(floor(q).add(ci.mul(13))).mul(0.4))
        .add(hashA(floor(p.mul(110))).sub(0.5).mul(0.08).mul(fine)));
      mortar.assign(vec3(0.62, 0.6, 0.57));
    });
    If(mortar.r.greaterThan(0), () => {
      col.assign(mix(pow(mortar, vec3(2.2)), col.mul(tone), mix(float(1), j, fine)));
      tone.assign(1);
      j.assign(1);
    });
    col.mulAssign(tone.mul(mix(float(1), mix(0.45, 1, j), fine)));
    const roughness = clamp(float(0.85).add(float(1).sub(j).mul(0.1))
      .sub(gPhoto.greaterThanEqual(0).select(gPhoto.sub(1).mul(0.12), float(0))), 0.35, 1);
    const height = j.mul(0.6).add(max(gPhoto, 0).mul(0.9));
    return surf(col, roughness, vec3(0), float(1), height, fine.mul(3));
  });
  return finish(mat, surface, { mask, relief: args.relief });
}

// ----------------------------------------------------------------------------- details walls

interface WallCuts {
  uCutN: Holder<number>;
  uCutA: Holder<THREE.Vector4[]>; uCutB: Holder<THREE.Vector4[]>;
  uCutP: Holder<THREE.Vector4[]>; uCutY: Holder<THREE.Vector2[]>;
  uZoneN: Holder<number>; uZoneEnd: Holder<number[]>; uZone: Holder<THREE.Vector2[]>;
}
interface DetailsArgs { cuts: WallCuts; quays: QuayCuts }

function detailsWall(args: DetailsArgs): THREE.Material {
  const mat = new MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const cuts = args.cuts;
  // discards: ramp quads and deck zones (details.ts setWallCuts/setDeckCuts), and
  // the open kinds — wire fence, balustrade, railing — whose keep tests follow
  // the GLSL chain's reachability (glass 0.549 is not a fence, and so on)
  const mask = (): N => {
    const uCutN = liveFloat(cuts.uCutN);
    const uCutA = uniformArray(cuts.uCutA.value, 'vec4') as N;
    const uCutB = uniformArray(cuts.uCutB.value, 'vec4') as N;
    const uCutP = uniformArray(cuts.uCutP.value, 'vec4') as N;
    const uCutY = uniformArray(cuts.uCutY.value, 'vec2') as N;
    const inZones = inRings(cuts.uZoneN, cuts.uZoneEnd, cuts.uZone, 8, 96);
    return Fn(() => {
      const u = uv() as N;
      const k = (vertexColor() as N).a;
      const wp = positionWorld as N;
      const dist = length(wp.sub(cameraPosition as N));
      const keep = float(1).toVar();
      const side = (p: N, a: N, b: N): N => {
        const d = b.sub(a);
        return sign(d.x.mul(p.y.sub(a.y)).sub(d.y.mul(p.x.sub(a.x))));
      };
      Loop(4, ({ i }: N) => {
        If(float(i).greaterThanEqual(uCutN), () => { Break(); });
        const p = wp.xz;
        const c0 = uCutA.element(i).xy, c1 = uCutA.element(i).zw;
        const c2 = uCutB.element(i).xy, c3 = uCutB.element(i).zw;
        const s = side(p, c0, c1).add(side(p, c1, c2)).add(side(p, c2, c3)).add(side(p, c3, c0));
        If(abs(s).greaterThanEqual(3.5), () => {
          const a = uCutP.element(i).xy;
          const d = uCutP.element(i).zw.sub(a);
          const t = clamp(p.sub(a).dot(d).div(d.dot(d)), 0, 1);
          If(wp.y.greaterThan(mix(uCutY.element(i).x, uCutY.element(i).y, t).add(0.02)).and(wp.y.lessThan(2.5)),
            () => { keep.assign(0); });
        });
      });
      // deck zones: the ring count is live, so the test is in the shader, as in GLSL
      // (inRings breaks out at once when the count is 0)
      const zoneHit = abs(k.sub(0.9)).lessThan(0.04).and(wp.y.lessThan(2.5)).and(inZones(wp.xz));
      If(zoneHit, () => { keep.assign(0); });
      // DBGT deck slab seaward of a quay edge (#357), as in the GLSL wall material
      const flapHit = abs(k.sub(0.9)).lessThan(0.04).and(wp.y.lessThan(2.5)).and(quayFlapNode(args.quays)(wp));
      If(flapHit, () => { keep.assign(0); });
      // wire fence: posts, diamond mesh thinned with distance (screen-space hash;
      // screenCoordinate's y runs down where gl_FragCoord's runs up — only the
      // stochastic thinning pattern differs)
      const post = step(fract(u.x.div(2.5)), 0.03);
      const g = fract(vec2(u.x.add(u.y), u.x.sub(u.y)).mul(9));
      const wire = step(min(min(g.x, float(1).sub(g.x)), min(g.y, float(1).sub(g.y))), 0.09);
      let fenceKeep: N = max(post, wire.mul(float(1).sub(ss(15, 45, dist))));
      fenceKeep = max(fenceKeep, step(hashA(screenCoordinate as N), 0.12).mul(ss(15, 45, dist)));
      fenceKeep = fenceKeep.mul(step(-0.1, u.y));
      const isFence = k.greaterThan(0.47).and(k.lessThanEqual(0.7))
        .and(k.greaterThan(0.56).and(k.lessThan(0.62)).not())
        .and(abs(k.sub(0.549)).greaterThanEqual(0.002));
      // balustrade
      const bx = fract(u.x.div(0.2)).sub(0.5);
      const bt = clamp(u.y.div(0.9), 0, 1);
      const bw = float(0.12)
        .add(sin(clamp(bt.sub(0.12).div(0.76), 0, 1).mul(3.14159)).mul(0.1))
        .sub(ss(0.55, 0.7, bt).mul(ss(0.85, 0.7, bt)).mul(0.05));
      const balKeep = max(step(abs(bx), bw), max(step(u.y, 0.1), step(0.82, u.y)));
      const isBal = k.greaterThan(0.42).and(k.lessThanEqual(0.47));
      // wrought-iron railing
      const bar = step(fract(u.x.div(0.13)), 0.16);
      const rails = max(step(u.y, 0.06), step(0.9, u.y).mul(step(u.y, 1.0)));
      const rc = vec2(fract(u.x.div(0.13)).sub(0.5), u.y.sub(0.2).div(0.13));
      const ring = step(abs(length(rc).sub(0.33)), 0.08).mul(step(abs(u.y.sub(0.2)), 0.08));
      const railKeep = mix(max(max(bar, rails), ring), step(hashA(screenCoordinate as N), 0.35), ss(25, 60, dist));
      const isRail = k.greaterThan(0.3).and(k.lessThanEqual(0.42));
      const kindKeep = isFence.select(fenceKeep, isBal.select(balKeep, isRail.select(railKeep, float(1))));
      return keep.mul(step(0.5, kindKeep)).greaterThan(0.5);
    })();
  };
  const surface = Fn(() => {
    const u = uv() as N;
    const k = (vertexColor() as N).a;
    const col = vcPow().toVar();
    const kindIs = (code: number) => abs(k.sub(code)).lessThan(0.002);
    If(kindIs(0.549), () => {            // glass
      const refl = float(0.25).add(ss(0, 2.5, fract(u.y.div(2.6)).mul(2.6)).mul(0.5))
        .add(noiseA(u.mul(vec2(0.6, 0.3))).mul(0.15));
      col.assign(mix(vec3(0.035, 0.045, 0.055), vec3(0.32, 0.4, 0.48), refl.mul(0.55)));
    }).ElseIf(kindIs(0.737), () => {      // wooden door
      const bx = fract(u.x.div(0.11));
      const grain = float(0.85).add(noiseA(vec2(u.x.mul(40), u.y.mul(2))).mul(0.15))
        .add(noiseA(u.mul(vec2(90, 6))).mul(0.06));
      col.mulAssign(grain.mul(mix(0.6, 1, ss(0, 0.06, min(bx, float(1).sub(bx))))));
    }).ElseIf(kindIs(0.690), () => {      // roller shutter
      const r = fract(u.y.div(0.065));
      const rib = float(0.72).add(ss(0, 0.3, r).mul(ss(1, 0.6, r)).mul(0.28));
      const streak = noiseA(vec2(u.x.mul(7), u.y.mul(0.6)));
      col.mulAssign(rib.mul(float(0.85).add(streak.mul(0.3))));
      col.assign(mix(col, vec3(0.42, 0.24, 0.12), ss(0.55, 0.9, streak).mul(0.25)));
    }).ElseIf(kindIs(0.925), () => {      // squared stone blocks
      const q0 = u.div(vec2(0.55, 0.28));
      const q = vec2(q0.x.add(mod(floor(q0.y), 2).mul(0.5)), q0.y);
      const f = fract(q);
      const joint = ss(0, 0.04, min(min(f.x, float(1).sub(f.x)).mul(0.55),
        min(f.y, float(1).sub(f.y)).mul(0.28)).div(0.02));
      const tone = float(0.86).add(hashA(floor(q)).mul(0.2)).add(noiseA(u.mul(9)).mul(0.08));
      col.mulAssign(tone.mul(mix(0.7, 1, joint)));
    }).ElseIf(k.greaterThan(0.99).or(k.greaterThan(0.97).and(k.lessThan(0.99))), () => {  // dry stone / rock
      const q = u.mul(vec2(3.2, 4.2));
      const iq = floor(q), fq = fract(q);
      const d1 = float(8).toVar(), d2 = float(8).toVar();
      const id = vec2(0).toVar();
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
        const gg = vec2(xx, yy);
        const o = vec2(hashA(iq.add(gg)), hashA(iq.add(gg).add(17.3))).mul(0.8).add(0.1);
        const d = length(gg.add(o).sub(fq));
        If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); id.assign(iq.add(gg)); })
          .ElseIf(d.lessThan(d2), () => { d2.assign(d); });
      }
      const edge = ss(0.03, 0.16, d2.sub(d1));
      const tone = float(0.7).add(hashA(id).mul(0.55)).add(noiseA(u.mul(11)).mul(0.12));
      col.mulAssign(tone.mul(mix(0.35, 1, edge)));
    }).ElseIf(k.greaterThan(0.85), () => {   // concrete
      col.mulAssign(float(0.9).add(noiseA(u.mul(3)).mul(0.12)).add(noiseA(u.mul(21)).mul(0.06)));
    }).ElseIf(k.greaterThan(0.80), () => {   // rusticated plaster
      const gy = fract(u.y.div(0.45));
      col.mulAssign(float(0.93).add(noiseA(u.mul(vec2(0.7, 2))).mul(0.08))
        .mul(mix(0.62, 1, ss(0, 0.06, min(gy, float(1).sub(gy))))));
    }).ElseIf(k.greaterThan(0.7), () => {    // plaster
      col.mulAssign(float(0.93).add(noiseA(u.mul(vec2(0.7, 2))).mul(0.1)));
      col.mulAssign(mix(0.8, 1, ss(0, 0.5, u.y)));
    }).ElseIf(k.greaterThan(0.56).and(k.lessThan(0.62)), () => {  // louvered shutters
      const slat = fract(u.y.div(0.055));
      col.mulAssign(float(0.78).add(ss(0, 0.35, slat).mul(ss(1, 0.75, slat)).mul(0.22)));
      col.mulAssign(float(0.95).add(noiseA(u.mul(13)).mul(0.05)));
    }).ElseIf(k.greaterThan(0.47), () => {   // wire fence: the mask keeps the wires
    }).ElseIf(k.greaterThan(0.42), () => {   // balustrade shading (mask keeps the shape)
      const bx = fract(u.x.div(0.2)).sub(0.5);
      const bt = clamp(u.y.div(0.9), 0, 1);
      const bw = float(0.12)
        .add(sin(clamp(bt.sub(0.12).div(0.76), 0, 1).mul(3.14159)).mul(0.1))
        .sub(ss(0.55, 0.7, bt).mul(ss(0.85, 0.7, bt)).mul(0.05));
      col.mulAssign(float(0.9).add(float(1).sub(abs(bx).div(max(bw, 0.01))).mul(0.15)));
    }).ElseIf(k.greaterThan(0.3), () => {    // railing: the mask keeps the bars
    }).Else(() => {                          // hedge
      const leaf = noiseA(u.mul(6)).mul(0.6).add(noiseA(u.mul(23)).mul(0.4));
      col.mulAssign(float(0.6).add(leaf.mul(0.8)));
    });
    return surf(col, float(0.95));
  });
  return finish(mat, surface, { mask });
}

// ----------------------------------------------------------------------------- terrain paint

interface PaintArgs { weights: THREE.Texture; rock: THREE.Texture }

function terrainPaint(args: PaintArgs): THREE.Material {
  const mat = new MeshStandardNodeMaterial({
    roughness: 1, metalness: 0, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const mask = (): N => Fn(() => {
    const w = texture(args.weights as N, uv() as N);
    const rk = texture(args.rock as N, uv() as N);
    return w.r.add(w.g).add(w.b).add(w.a).add(rk.r).greaterThanEqual(0.02);
  })();
  const surface = Fn(() => {
    // both weight textures are sampled hoisted, before any branch (there are none)
    const w = texture(args.weights as N, uv() as N).toVar('paintWeights');
    const rk = texture(args.rock as N, uv() as N).toVar('paintRock');
    const wp = positionWorld as N;
    const p = wp.xz;
    const total = w.r.add(w.g).add(w.b).add(w.a).add(rk.r);
    const dist = length(wp.sub(cameraPosition as N));
    const slope = float(1).sub(clamp((normalWorld as N).y, 0, 1));
    const paintSand = vec3(0.78, 0.69, 0.52)
      .mul(float(0.92).add(fbmB(p.mul(0.35)).mul(0.16)))
      .mul(float(0.96).add(sin(p.x.mul(2.1).add(p.y.mul(1.3)).add(noiseB(p.mul(0.8)).mul(6))).mul(0.08)))
      .mul(float(0.94).add(hashB(floor(p.mul(22))).mul(0.12)));
    const blades = noiseB(vec2(p.x.mul(14), p.y.mul(3))).mul(noiseB(vec2(p.x.mul(3), p.y.mul(14))));
    const paintGrass = mix(vec3(0.42, 0.44, 0.20), vec3(0.16, 0.34, 0.12), fbmB(p.mul(0.22)))
      .mul(float(0.82).add(blades.mul(0.5).mul(exp(dist.mul(-0.02)))))
      .mul(float(0.9).add(noiseB(p.mul(1.7)).mul(0.2)));
    const paintEarth = mix(vec3(0.36, 0.26, 0.17), vec3(0.5, 0.39, 0.27), fbmB(p.mul(0.5)))
      .mul(float(0.85).add(noiseB(p.mul(3.1)).mul(0.3)))
      .mul(float(0.92).add(hashB(floor(p.mul(16))).mul(0.16)));
    const g = p.mul(2.6), id = floor(g), f = fract(g).sub(0.5);
    const jitter = vec2(hashB(id), hashB(id.add(7))).sub(0.5);
    const dStone = length(f.sub(jitter.mul(0.45)));
    const stoneTone = float(0.75).add(hashB(id.add(3)).mul(0.5));
    let paintStones: N = mix(vec3(0.52, 0.49, 0.45), vec3(0.62, 0.56, 0.47), hashB(id.add(5))).mul(stoneTone);
    paintStones = paintStones.mul(float(1.08).sub(ss(0.1, 0.5, dStone).mul(0.55)));
    paintStones = mix(vec3(0.4, 0.35, 0.28), paintStones, ss(0.52, 0.4, dStone));
    const crack = ss(0.46, 0.5, abs(noiseB(p.mul(1.3)).sub(0.5)));
    const paintRock = mix(vec3(0.45, 0.43, 0.41), vec3(0.6, 0.57, 0.52), fbmB(p.mul(0.6)))
      .mul(float(0.82).add(noiseB(p.mul(2.4)).mul(0.36)))
      .mul(float(0.9).add(sin(p.y.mul(3).add(fbmB(p).mul(9))).mul(0.2)))
      .mul(float(0.75).add(crack.mul(0.25)))
      .mul(mix(float(1), float(0.72), slope));
    const col = paintSand.mul(w.r).add(paintGrass.mul(w.g)).add(paintEarth.mul(w.b))
      .add(paintStones.mul(w.a)).add(paintRock.mul(rk.r)).div(max(total, 0.001));
    return surf(col, float(1), vec3(0), clamp(total, 0, 1));
  });
  return finish(mat, surface, { mask });
}

// ----------------------------------------------------------------------------- terrain (detail + far)

interface BeachArg {
  x: number; z: number; ax: number; az: number; len: number;
  land: number; sea: number; seaSign: number; rgb: [number, number, number];
}
interface CrossingArg { x: number; z: number; ux: number; uz: number; a: number; d: number; sk: number }

/** sand.ts capsules, unrolled: weight, strip core and dry albedo at p (metres). */
function sandZone(beaches: BeachArg[], p: N): { w: N; core: N; col: N } {
  let w: N = float(0);
  let core: N = float(0);
  let col: N = vec3(0.66, 0.58, 0.42);
  for (const b of beaches) {
    const l = Math.hypot(b.ax, b.az);
    const axx = b.ax / l, axz = b.az / l;
    const d = p.sub(vec2(b.x, b.z));
    const along = d.dot(vec2(axx, axz));
    const across = d.dot(vec2(-axz, axx));
    const over = max(abs(along).sub(b.len / 2), 0);
    const dist = length(vec2(over, across));
    const side = across.mul(b.seaSign).greaterThan(0).select(float(b.sea), float(b.land));
    const t = abs(across).div(abs(across).add(over).add(1e-6));
    const hw = float(12).add(side.sub(12).mul(t));
    const cw = float(1).sub(smoothstep(hw.mul(0.7), hw.add(2.5), dist));
    core = max(core, float(1).sub(smoothstep(hw.sub(1.2), hw.add(0.8), dist)));
    col = cw.greaterThan(w).select(vec3(b.rgb[0], b.rgb[1], b.rgb[2]), col);
    w = max(w, cw);
  }
  return { w, core, col };
}

/** sand.ts sandPaint: clean-sand paint weight over the (blurred) photo. */
function sandPaint(w: N, core: N, photo: N): N {
  const lum = photo.x.mul(0.2126).add(photo.y.mul(0.7152)).add(photo.z.mul(0.0722));
  const pale = ss(0.09, 0.26, lum).mul(float(1).sub(ss(0.008, 0.05, photo.y.sub(photo.x))));
  const warm = ss(0.01, 0.05, photo.x.sub(photo.z));
  const gate = pale.mul(mix(0.3, 1, warm));
  const gateCore = ss(0.02, 0.07, lum).mul(float(1).sub(ss(0.005, 0.035, photo.y.sub(photo.x))));
  return max(w.mul(gate), core.mul(gateCore));
}

/** terrain.ts asphalt(): worn road asphalt at p, linear colour. fwidth is taken
 *  at the top level of the surface Fn, in uniform control flow, as in GLSL. */
function asphalt(p: N, dist: N): N {
  const near = float(1).sub(ss(6, 30, dist));
  const mid = float(1).sub(ss(30, 160, dist));
  let base: N = float(0.115).mul(float(0.9).add(noiseA(p.mul(0.21)).mul(0.2)))
    .mul(float(0.95).add(noiseA(p.mul(1.7)).mul(0.1)));
  const pf = noiseA(p.mul(0.11).add(7.3)).mul(0.65).add(noiseA(p.mul(0.47)).mul(0.35));
  const patchv = ss(0.715, 0.725, pf);
  base = base.mul(mix(1, 0.84, patchv));
  const seam = float(1).sub(ss(0, 0.01, abs(pf.sub(0.72))));
  const cn = noiseA(p.mul(0.9).add(3.1)).mul(0.7).add(noiseA(p.mul(3.7)).mul(0.3));
  const cw = max(fwidth(cn).mul(0.8), 0.004);
  const crack = float(1).sub(smoothstep(float(0), cw, abs(cn.sub(0.5))))
    .mul(ss(0.68, 0.8, noiseA(p.mul(0.05).add(11)))).mul(float(1).sub(patchv));
  const stain = ss(0.78, 0.92, noiseA(p.mul(0.6).add(19)).mul(0.6).add(noiseA(p.mul(2.3)).mul(0.4)));
  let v: N = base.mul(float(1).sub(stain.mul(0.15)))
    .mul(float(1).sub(crack.mul(0.35).mul(mid)))
    .mul(float(1).sub(seam.mul(0.3).mul(mid)));
  const gp = p.mul(40), gi = floor(gp);
  const gh = hashA(gi);
  const gr = float(0.18).add(hashA(gi.add(17)).mul(0.22));
  const dot1 = float(1).sub(smoothstep(gr.mul(0.6), gr,
    length(fract(gp).sub(0.5).sub(vec2(gh, hashA(gi.add(5))).sub(0.5).mul(0.25)))));
  const grain = dot1.mul(step(0.55, gh).mul(0.55).sub(step(gh, 0.2).mul(0.3)));
  v = v.mul(float(1).add(near.mul(grain.add(noiseA(p.mul(23)).sub(0.5).mul(0.16))))
    .add(mid.mul(noiseA(p.mul(7)).sub(0.5).mul(0.1))));
  return vec3(v.mul(1.03), v, v.mul(0.95));
}

/** terrain.ts seabed(): the sea floor from the blurred photo, never the photo itself. */
function seabed(p: N, y: N, photo: N, detail: N): N {
  const depth = max(y.negate(), 0);
  const lum = photo.x.mul(0.2126).add(photo.y.mul(0.7152)).add(photo.z.mul(0.0722));
  const mosaic = noiseA(p.mul(0.045)).mul(0.6).add(noiseA(p.mul(0.17).add(13.1)).mul(0.4));
  const sandW = ss(0.10, 0.30, lum.add(photo.y.sub(photo.x).mul(0.30)).add(mosaic.sub(0.5).mul(0.07)));
  const weedW = float(1).sub(sandW)
    .mul(ss(-0.015, 0.045, photo.y.sub(photo.x).add(mosaic.sub(0.5).mul(0.035))));
  const ripple = sin(p.x.mul(0.82).add(p.y.mul(0.57)).mul(2.3).add(noiseA(p.mul(0.32)).mul(5)));
  const sand = vec3(0.47, 0.42, 0.30)
    .mul(float(0.90).add(noiseA(p.mul(0.9)).mul(0.12))
      .add(detail.mul(noiseA(p.mul(6)).sub(0.5).mul(0.10).add(noiseA(p.mul(21)).sub(0.5).mul(0.08)))))
    .mul(float(1).add(ripple.mul(0.045).mul(float(1).sub(ss(1.5, 5, depth)))));
  const clump = noiseA(p.mul(0.75)).mul(0.55).add(noiseA(p.mul(2.6).add(4.7)).mul(0.45));
  const weed = vec3(0.030, 0.085, 0.045).mul(float(0.65).add(clump.mul(0.75)))
    .mul(float(1).add(detail.mul(0.25).mul(noiseA(p.mul(vec2(7, 1.6))).sub(0.5))));
  const rock = vec3(0.145, 0.130, 0.110)
    .mul(float(0.72).add(noiseA(p.mul(1.35).add(8.2)).mul(0.55))
      .add(detail.mul(0.22).mul(noiseA(p.mul(8)).sub(0.5))));
  let col: N = mix(mix(rock, weed, weedW), sand, sandW);
  col = col.mul(exp(depth.negate().mul(vec3(0.30, 0.11, 0.055))));
  return mix(col, vec3(0.012, 0.065, 0.085), ss(4, 12, depth).mul(0.65));
}

interface TerrainDetailArgs {
  map: THREE.Texture; mask: THREE.Texture; lights: THREE.Texture;
  night: Holder<number>; crossings: CrossingArg[]; beaches: BeachArg[]; cuts: PavingCuts; quays: QuayCuts;
}

function terrainDetail(args: TerrainDetailArgs): THREE.Material {
  const mat = new MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const uNight = liveFloat(args.night);
  const uSandT = (uniform as N)(0).onRenderUpdate(() => performance.now() / 1000);
  const xs = args.crossings.slice(0, 8);
  const uXA = uniformArray(
    Array.from({ length: 8 }, (_, i) => xs[i] ? new THREE.Vector4(xs[i].x, xs[i].z, xs[i].ux, xs[i].uz) : new THREE.Vector4()),
    'vec4') as N;
  const uXB = uniformArray(
    Array.from({ length: 8 }, (_, i) => xs[i] ? new THREE.Vector4(xs[i].a, xs[i].d, xs[i].sk, 0) : new THREE.Vector4()),
    'vec4') as N;
  const mask = (): N => Fn(() => {
    const inCuts = inRings(args.cuts.uPavCutN, args.cuts.uPavCutEnd, args.cuts.uPavCut, 8, 96);
    const flap = quayFlapNode(args.quays);
    return inCuts((positionWorld as N).xz).or(flap(positionWorld as N)).not();
  })();
  const surface = Fn(() => {
    const wp = positionWorld as N;
    const p = wp.xz;
    // map/mask/lights and the two blurred-photo bias samples are hoisted Vars,
    // taken in uniform control flow before any branch (GLSL sampled the bias
    // copies inside the sand/sea branches)
    const base = texture(args.map as N, uv() as N).rgb.toVar('terrainBase');
    const m = texture(args.mask as N, uv() as N).rgb.toVar('terrainMask');
    const pool = texture(args.lights as N, uv() as N).r.toVar('terrainLights');
    const blur35 = texture(args.map as N, uv() as N).bias(float(3.5)).rgb.toVar('terrainBlur35');
    const blur4 = texture(args.map as N, uv() as N).bias(float(4)).rgb.toVar('terrainBlur4');
    const dist = length(wp.sub(cameraPosition as N));
    const k = float(1).sub(ss(40, 260, dist));
    const c = base.toVar();
    const n1 = noiseA(p.mul(1.3)), n2 = noiseA(p.mul(5.1)), n3 = noiseA(p.mul(17)), n4 = noiseA(p.mul(0.23));
    const cover = floor(m.b.mul(4).add(0.5));
    c.mulAssign(float(0.92).add(n4.mul(0.16)));
    If(cover.equal(1), () => {
      c.mulAssign(float(1).add(k.mul(noiseA(p.mul(vec2(3, 11))).sub(0.5).mul(0.22).add(n3.sub(0.5).mul(0.12)))));
    }).ElseIf(cover.equal(2), () => {
      const clump = ss(0.45, 0.75, noiseA(p.mul(0.9)).mul(0.6).add(n2.mul(0.4)));
      c.mulAssign(float(1).add(k.mul(clump.mul(-0.18).add(n3.sub(0.5).mul(0.12)))));
    }).ElseIf(cover.equal(3), () => {
      c.mulAssign(float(1).add(k.mul(ss(0.4, 0.8, n1).mul(-0.25).add(n3.sub(0.5).mul(0.15)))));
    }).ElseIf(cover.equal(4), () => {
      c.assign(mix(c, c.mul(vec3(1.12, 1.06, 0.96)), k));
      c.mulAssign(float(1).add(k.mul(n3.sub(0.5).mul(0.18).sub(step(0.92, hashA(floor(p.mul(9)))).mul(0.25)))));
    }).Else(() => {
      c.mulAssign(float(1).add(k.mul(n2.sub(0.5).mul(0.16).add(n3.sub(0.5).mul(0.1)))));
    });
    const sandWetF = float(0).toVar();
    const sandWF = float(0).toVar();
    const sandColF = vec3(0).toVar();
    if (args.beaches.length) {
      const zone = sandZone(args.beaches, p);
      const band = ss(-4.5, -2, wp.y).mul(float(1).sub(ss(1.7, 3.4, wp.y)))
        .mul(ss(0.5, 0.85, (normalWorld as N).y));
      const sw = zone.w.mul(band);
      const score = zone.core.mul(band);
      const paint = sandPaint(sw, score, blur35);
      const swPaint = mix(sw, paint, ss(-0.15, 0.45, wp.y));
      If(sw.greaterThan(0.001), () => {
        const wet = float(1).sub(ss(0.12, 0.85, wp.y)).toVar();
        const swash = float(0.5).add(sin(uSandT.mul(0.55).add(noiseA(p.mul(0.08)).mul(6.2831))).mul(0.5));
        wet.assign(max(wet, float(1).sub(ss(0.02, 0.5, wp.y)).mul(float(0.5).add(swash.mul(0.5)))));
        const nearK = float(1).sub(ss(8, 45, dist));
        const sc = zone.col.mul(float(0.90).add(noiseA(p.mul(0.11)).mul(0.20))
          .add(noiseA(p.mul(0.9)).sub(0.5).mul(0.08))).toVar();
        If(nearK.greaterThan(0.01), () => {
          const rip = sin(p.x.mul(0.83).add(p.y.mul(0.55)).mul(34).add(noiseA(p.mul(0.7)).mul(7)));
          sc.mulAssign(float(1).add(nearK.mul(float(1).sub(wet.mul(0.7)))
            .mul(rip.mul(0.055).add(noiseA(p.mul(23)).sub(0.5).mul(0.11)).add(noiseA(p.mul(61)).sub(0.5).mul(0.07)))));
          const gg = hashA(floor(p.mul(90)));
          sc.mulAssign(float(1).add(nearK.mul(step(0.93, gg).mul(0.35).sub(step(gg, 0.07).mul(0.25)))));
          sc.addAssign(nearK.mul(float(1).sub(wet)).mul(step(0.997, hashA(floor(p.mul(140))))).mul(0.30));
          sc.assign(mix(sc, vec3(0.72, 0.69, 0.64),
            step(0.997, hashA(floor(p.mul(16)).add(31))).mul(nearK).mul(0.4)));
        });
        sc.mulAssign(mix(float(1), float(0.56), wet).mul(mix(vec3(1), vec3(0.92, 0.96, 1.03), wet)));
        c.assign(mix(c, sc, swPaint));
        sandWetF.assign(swPaint.mul(wet));
        sandWF.assign(sw);
        sandColF.assign(zone.col);
      });
    }
    c.assign(mix(c, asphalt(p, dist), ss(0.25, 0.75, m.r)));
    const q0 = p.mul(vec2(1.15, 1.75));
    const q = vec2(q0.x.add(hashA(vec2(floor(q0.y), 5)).mul(0.8)), q0.y);
    const f = fract(q);
    const joint = float(1).sub(ss(0, 0.035, min(min(f.x, float(1).sub(f.x)), min(f.y, float(1).sub(f.y)))));
    const slab = hashA(floor(q));
    const stone = vec3(0.50, 0.38, 0.31).mul(float(0.9).add(slab.mul(0.16)))
      .mul(float(0.96).add(noiseA(p.mul(3)).mul(0.08)))
      .mul(float(1).sub(joint.mul(0.3).mul(k)));
    c.assign(mix(c, stone, m.g.mul(0.85)));
    // zebra crossings: uniformArray, baked count; fwidth inside a loop whose
    // index and break are the same for every fragment (uniform control flow)
    Loop(8, ({ i }: N) => {
      If(float(i).greaterThanEqual(xs.length), () => { Break(); });
      const d = p.sub(uXA.element(i).xy);
      const u = uXA.element(i).zw;
      const nn = vec2(u.y.negate(), u.x);
      const ac = d.dot(nn);
      const al = d.dot(u).sub(ac.mul(uXB.element(i).z));
      const kk = floor(uXB.element(i).x.mul(2).add(1));
      const ha = kk.sub(1).mul(0.5).add(0.25);
      const hd = uXB.element(i).y;
      const aw = max(fwidth(ac), 1e-4), lw = max(fwidth(al), 1e-4);
      const inside = float(1).sub(smoothstep(ha.sub(aw), ha.add(aw), abs(ac)))
        .mul(float(1).sub(smoothstep(hd.sub(lw), hd.add(lw), abs(al))));
      const ff = abs(fract(ac.add(kk.sub(1).mul(0.5)).add(0.5)).sub(0.5));
      const stripe = mix(float(1).sub(smoothstep(float(0.25).sub(aw), float(0.25).add(aw), ff)),
        float(0.5), ss(0.15, 0.45, aw));
      const wear = ss(0.5, 0.85, noiseA(p.mul(1.9).add(float(i).mul(7))).mul(0.6).add(noiseA(p.mul(8)).mul(0.4)));
      const paint = inside.mul(stripe).mul(float(0.92).sub(wear.mul(0.55)))
        .mul(float(0.9).add(n3.mul(0.1)));
      c.assign(mix(c, vec3(0.62, 0.62, 0.6), paint));
    });
    const sea = float(1).sub(ss(-0.12, 0.18, wp.y));
    c.assign(mix(c, seabed(p, wp.y, blur4, k), sea));
    If(sea.greaterThan(0).and(sandWF.greaterThan(0.001)), () => {
      const depth = max(wp.y.negate(), 0);
      const under = sandColF.mul(0.62).mul(exp(depth.negate().mul(vec3(0.30, 0.11, 0.055))));
      c.assign(mix(c, under, sandWF.mul(sea).mul(0.8)));
    });
    const emissive = c.mul(0.7).add(0.015).mul(vec3(1.0, 0.58, 0.26))
      .mul(pool).mul(pool).mul(1.6).mul(uNight);
    return surf(c, mix(float(1), float(0.38), sandWetF), emissive);
  });
  return finish(mat, surface, { mask });
}

interface TerrainFarArgs {
  map: THREE.Texture; lights: THREE.Texture; night: Holder<number>;
  mask: THREE.Texture; maskOrigin: [number, number]; maskSize: [number, number];
  tileSize: number; beaches: BeachArg[];
}

function terrainFar(args: TerrainFarArgs): THREE.Material {
  const mat = new MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const uNight = liveFloat(args.night);
  const mask = (): N => Fn(() => {
    const wp = positionWorld as N;
    const ti = floor(vec2(wp.x, wp.z.negate()).div(args.tileSize))
      .sub(vec2(args.maskOrigin[0], args.maskOrigin[1]));
    // sampled hoisted; outside the tile grid the clamped edge texel is read and ignored
    const covered = texture(args.mask as N,
      ti.add(0.5).div(vec2(args.maskSize[0], args.maskSize[1]))).r.toVar('farCovered');
    const inside = ti.x.greaterThanEqual(0).and(ti.y.greaterThanEqual(0))
      .and(ti.x.lessThan(args.maskSize[0])).and(ti.y.lessThan(args.maskSize[1]));
    return inside.and(covered.greaterThan(0.5)).not();
  })();
  const surface = Fn(() => {
    const wp = positionWorld as N;
    const base = texture(args.map as N, uv() as N).rgb.toVar('farBase');
    const pool = texture(args.lights as N, uv() as N).r.toVar('farLights');
    const blur2 = texture(args.map as N, uv() as N).bias(float(2)).rgb.toVar('farBlur2');
    const c = base.toVar();
    const floorY = wp.y.add(0.4);
    const sea = float(1).sub(ss(-0.12, 0.18, floorY));
    c.assign(mix(c, seabed(wp.xz, floorY, blur2, float(0)), sea));
    const zone = sandZone(args.beaches, wp.xz);
    const band = ss(-4.5, -2, floorY).mul(float(1).sub(ss(1.7, 3.4, floorY)));
    const sw0 = zone.w.mul(band);
    const score = zone.core.mul(band);
    const paint = sandPaint(sw0, score, c);
    const sw = mix(sw0, paint, ss(-0.15, 0.45, floorY));
    If(sw.greaterThan(0.001), () => {
      const wet = float(1).sub(ss(0.12, 0.85, floorY));
      c.assign(mix(c, zone.col.mul(mix(float(1), float(0.56), wet))
        .mul(float(0.92).add(noiseA(wp.xz.mul(0.11)).mul(0.16))), sw.mul(0.98)));
    });
    const emissive = vec3(1.0, 0.6, 0.3).mul(pow(pool, 1.5)).mul(0.3).mul(uNight);
    return surf(c, float(1), emissive);
  });
  return finish(mat, surface, { mask });
}

export function complexNodeMaterial(name: string, args?: unknown): THREE.Material | undefined {
  switch (name) {
    case 'buildings': return buildings(args as BuildingsArgs);
    case 'paving': return paving(args as PavingArgs);
    case 'details-wall': return detailsWall(args as DetailsArgs);
    case 'terrain-paint': return terrainPaint(args as PaintArgs);
    case 'terrain-detail': return terrainDetail(args as TerrainDetailArgs);
    case 'terrain-far': return terrainFar(args as TerrainFarArgs);
    default: return undefined;
  }
}

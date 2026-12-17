import * as THREE from 'three';
import {
  Bend, BREAKABLES, fallDirection, impactOutcome, restoreDue, Topple,
  type BreakableKind, type FallenState, type ImpactOutcome,
} from './breakable';
import type { Colliders } from './colliders';
import type { Trees } from './details';
import type { Editor } from './editor';
import { noiseBehind, noiseGain, noisePan, behindGain } from './positional';
import { audioOut } from './audiosettings';

/**
 * The world side of issue #342: signs, black lamp posts and small trees fall
 * when a car hits them. The objects stay instanced / merged exactly as before
 * until one is hit; only that one becomes dynamic (its tilt is written to its
 * instance matrix / proxy, details.ts and daynight.ts), its standing collider
 * goes at once so the car passes slowed, and a low collider lies where it
 * fell. The pure rules (thresholds, slowing, the topple) are breakable.ts.
 *
 * Detection runs just before a vehicle moves (the player's car and the
 * companions'), with a lookahead of one step: the collider would otherwise
 * have stopped the car against the post before anyone saw the speed it hit
 * with. Remote players' hits arrive as shared fallen state (sync.ts) and are
 * played here the same way; a late joiner finds them already down.
 */

export interface VehicleHit {
  id: string;
  x: number; z: number; yaw: number;
  vx: number; vz: number;
  halfL: number; halfW: number;
  /** the step about to be taken (s), for the lookahead */
  dt: number;
}

interface Falling {
  state: FallenState;
  height: number;
  topple: Topple;
  /** a generated tree (details.ts) rather than an editor object */
  tree: boolean;
  thudded: boolean;
}

interface Bending {
  key: string; kind: BreakableKind; dx: number; dz: number; bend: Bend; tree: boolean;
}

/** positional impact / fall sounds, made with WebAudio like the car's */
class BreakableAudio {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  resume() {
    if (!this.ctx) {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const n = this.ctx.sampleRate, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  /** metal sign/lamp clangs and rings; a tree cracks and rustles */
  hit(kind: BreakableKind, strength: number, gain: number, pan: number, behind: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || gain <= 0) return;
    const t = c.currentTime, out = c.createGain();
    out.gain.value = Math.min(0.5, 0.12 + strength * 0.3) * gain * behindGain(behind);
    const p = c.createStereoPanner(); p.pan.value = pan;
    out.connect(p); p.connect(audioOut(c, 'effects'));
    const burst = (freq: number, q: number, dur: number, level: number, type: BiquadFilterType = 'bandpass') => {
      const src = c.createBufferSource(); src.buffer = this.noise!;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq * (1 - 0.4 * behind); f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(level, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
    };
    if (kind === 'tree') {
      burst(700, 1.2, 0.35, 0.9);            // trunk crack
      burst(2600, 0.7, 0.7, 0.5, 'highpass'); // leaves
      burst(160, 1, 0.25, 0.8, 'lowpass');    // thump
    } else {
      burst(kind === 'lamp' ? 900 : 1500, 6, 0.5, 0.8);   // clang
      burst(240, 1, 0.3, 1, 'lowpass');                   // body thump
      // the post ringing as it goes over
      const osc = c.createOscillator(); osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'lamp' ? 320 : 520, t);
      osc.frequency.exponentialRampToValueAtTime(kind === 'lamp' ? 140 : 260, t + 0.6);
      const g = c.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      osc.connect(g); g.connect(out); osc.start(t); osc.stop(t + 0.75);
      if (kind === 'lamp') burst(5200, 2, 0.18, 0.35, 'highpass');   // sparks / glass
    }
  }
  /** it lands: a duller thud, leaves for a tree */
  land(kind: BreakableKind, gain: number, pan: number, behind: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || gain <= 0) return;
    const t = c.currentTime, out = c.createGain();
    out.gain.value = 0.3 * gain * behindGain(behind);
    const p = c.createStereoPanner(); p.pan.value = pan;
    out.connect(p); p.connect(audioOut(c, 'effects'));
    const src = c.createBufferSource(); src.buffer = this.noise!;
    const f = c.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = (kind === 'tree' ? 500 : 300) * (1 - 0.4 * behind);
    const g = c.createGain();
    g.gain.setValueAtTime(1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.5); src.stop(t + 0.45);
  }
}

export class Breakables {
  readonly group = new THREE.Group();
  private falling = new Map<string, Falling>();
  private bending = new Map<string, Bending>();
  /** contact already counted, per vehicle and object, until they part */
  private touching = new Set<string>();
  private audio = new BreakableAudio();
  private particles: { pts: THREE.Points; vel: Float32Array; life: number; max: number }[] = [];
  private restoreT = 0;
  /** a local hit knocked one down: share it (sync.ts) */
  onFallen?: (f: FallenState) => void;
  /** one was put back here: share it */
  onRestored?: (key: string) => void;
  /** where the listener is, for the positional sounds */
  listener: () => { x: number; z: number; yaw: number } = () => ({ x: 0, z: 0, yaw: 0 });

  constructor(private editor: Editor, private trees: Trees, private colliders: Colliders,
    private groundY: (x: number, z: number) => number) {
    this.group.name = 'breakables';
  }

  resumeAudio() { this.audio.resume(); }
  get fallenCount() { return this.falling.size; }
  isFallen(key: string) { return this.falling.has(key); }
  fallenStates(): FallenState[] { return [...this.falling.values()].map((f) => f.state); }

  private soundAt(kind: BreakableKind, x: number, z: number, strength: number, land = false) {
    const l = this.listener();
    const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz);
    const gain = noiseGain(d, 1.2);
    if (gain <= 0) return;
    const pan = noisePan(l.yaw, dx, dz), behind = noiseBehind(l.yaw, dx, dz);
    if (land) this.audio.land(kind, gain, pan, behind);
    else this.audio.hit(kind, strength, gain, pan, behind);
  }

  /** sparks off a lamp, leaves off a tree, dust off a sign: one small burst */
  private burst(kind: BreakableKind, x: number, y: number, z: number, dx: number, dz: number) {
    const n = kind === 'tree' ? 60 : 36;
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos.set([x, y + 0.4 + Math.random() * (kind === 'lamp' ? 2.5 : 1.2), z], i * 3);
      vel.set([dx * (1 + Math.random() * 2.5) + (Math.random() - 0.5) * 2,
        0.6 + Math.random() * (kind === 'tree' ? 1.4 : 2.2),
        dz * (1 + Math.random() * 2.5) + (Math.random() - 0.5) * 2], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: kind === 'tree' ? 0x5d7a3a : kind === 'lamp' ? 0xffc266 : 0xcfd4d8,
      size: kind === 'tree' ? 0.16 : 0.07, transparent: true, opacity: 0.95, depthWrite: false,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.particles.push({ pts, vel, life: 0, max: kind === 'tree' ? 1.6 : 0.9 });
  }

  private applyTilt(f: Falling) {
    const a = f.topple.angle;
    if (f.tree) this.trees.setFallen(f.state.key, f.state.dx, f.state.dz, a);
    else this.editor.setTilt(f.state.key, f.state.dx, f.state.dz, a);
  }

  /** start (or, with settled, place) a fall: local hit, remote hit, late join */
  knock(state: FallenState, height: number, tree: boolean, settled = false) {
    if (this.falling.has(state.key)) return;
    this.bending.delete(state.key);
    const topple = new Topple(state.kind);
    if (settled) { topple.angle = BREAKABLES[state.kind].restAngle; topple.vel = 0; topple.resting = true; topple.landed = true; }
    const f: Falling = { state, height, topple, tree, thudded: settled };
    this.falling.set(state.key, f);
    this.applyTilt(f);
    // the fallen trunk/post as a low obstacle (editor objects get theirs from
    // the editor; generated trees need it here)
    if (tree) {
      const y = this.groundY(state.x, state.z);
      const len = height * 0.8;
      this.colliders.set(`fallen:${state.key}`, [{
        x0: state.x, z0: state.z, x1: state.x + state.dx * len, z1: state.z + state.dz * len, top: y + 0.38,
      }]);
    }
    if (!settled) {
      this.soundAt(state.kind, state.x, state.z, 0.8);
      this.burst(state.kind, state.x, this.groundY(state.x, state.z), state.z, state.dx, state.dz);
    }
  }

  /** shared state from the server: the whole list on connecting, then singles */
  applyShared(list: FallenState[], full: boolean) {
    const now = Date.now();
    for (const s of list) {
      if (this.falling.has(s.key)) continue;
      const tree = s.key.startsWith('tree:');
      const pose = tree ? undefined : this.editor.breakablePose(s.key);
      const height = pose?.height ?? BREAKABLES[s.kind].height;
      // fresh falls play out; old ones are simply found lying there
      this.knock(s, height, tree, now - s.at > 4000);
    }
    if (full) {
      const want = new Set(list.map((s) => s.key));
      for (const key of [...this.falling.keys()]) if (!want.has(key)) this.restore(key, false);
    }
  }

  /** put one back up (restored in time, or the editor moved/removed it) */
  restore(key: string, share = true) {
    const f = this.falling.get(key);
    if (!f) return;
    this.falling.delete(key);
    if (f.tree) { this.trees.setFallen(key, f.state.dx, f.state.dz, 0); this.colliders.remove(`fallen:${key}`); }
    else this.editor.setTilt(key, f.state.dx, f.state.dz, 0);
    if (share) this.onRestored?.(key);
  }

  /**
   * A vehicle is about to move: what breakable thing is its nose (or tail, in
   * reverse) reaching, and what does the hit do? Returns the outcome for the
   * caller to apply to the vehicle (slow it, slew it, dent it), or null.
   */
  checkVehicle(v: VehicleHit): { outcome: ImpactOutcome; kind: BreakableKind; x: number; z: number } | null {
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 0.7) return null;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);       // forward
    const lx = Math.cos(v.yaw), lz = -Math.sin(v.yaw);        // left... (right is -l)
    const reach = v.halfL + speed * v.dt + 0.25;
    const rad = reach + v.halfW + 1;
    const candidates: { key: string; kind: BreakableKind; x: number; y: number; z: number; height: number; radius: number; tree: boolean }[] = [];
    for (const b of this.editor.breakablesNear(v.x, v.z, rad)) candidates.push({ ...b, tree: false });
    for (const t of this.trees.nearby(v.x, v.z, rad)) {
      // small trees only: a trunk a car can break, not a pine of the woods;
      // shrubs (cls 0, under 3 m, never solid) are brushed through already
      if (t.fallen || t.h < 3 || t.h > 6.5) continue;
      candidates.push({ key: t.key, kind: 'tree', x: t.x, y: t.y, z: t.z, height: t.h,
        radius: Math.min(0.35, 0.12 + t.h * 0.015), tree: true });
    }
    let best: typeof candidates[number] | undefined, bestInto = 0, bestOffset = 0;
    const stillTouching = new Set<string>();
    for (const c of candidates) {
      if (this.falling.has(c.key)) continue;
      const dx = c.x - v.x, dz = c.z - v.z;
      const along = dx * fx + dz * fz;          // + ahead of the centre
      const side = dx * lx + dz * lz;           // + to the left
      if (Math.abs(along) > reach + c.radius || Math.abs(side) > v.halfW + c.radius) continue;
      const touchKey = `${v.id}|${c.key}`;
      stillTouching.add(touchKey);
      if (this.touching.has(touchKey)) continue;   // same contact, counted once
      // speed into it: towards the object from the car's centre
      const d = Math.hypot(dx, dz) || 1;
      const into = (v.vx * dx + v.vz * dz) / d;
      if (into < 0.7) continue;
      if (into > bestInto) { best = c; bestInto = into; bestOffset = Math.max(-1, Math.min(1, side / Math.max(0.4, v.halfW))); }
    }
    // forget contacts this vehicle has left, so backing up and hitting again counts
    for (const k of [...this.touching]) if (k.startsWith(`${v.id}|`) && !stillTouching.has(k)) this.touching.delete(k);
    if (!best) return null;
    this.touching.add(`${v.id}|${best.key}`);
    const outcome = impactOutcome(best.kind, speed, bestInto, bestOffset);
    const [dx, dz] = fallDirection(v.vx, v.vz, bestOffset);
    if (outcome.falls) {
      const state: FallenState = { key: best.key, kind: best.kind, x: best.x, z: best.z, dx, dz, at: Date.now() };
      this.knock(state, best.height, best.tree);
      this.onFallen?.(state);
    } else if (!this.bending.has(best.key)) {
      this.bending.set(best.key, { key: best.key, kind: best.kind, dx, dz, bend: new Bend(best.kind, outcome.bend), tree: best.tree });
      this.soundAt(best.kind, best.x, best.z, 0.35);
    }
    return { outcome, kind: best.kind, x: best.x, z: best.z };
  }

  /**
   * Every frame: topples and bends play out, particles fall, and old fallen
   * objects nobody is watching are put back (shared, so the world does not
   * stay bare for ever and nothing reappears in front of anybody).
   * `players` is everybody's position, for the restore's clear radius.
   */
  update(dt: number, players: readonly { x: number; z: number }[]) {
    for (const f of this.falling.values()) {
      if (f.topple.resting) continue;
      const wasLanded = f.topple.landed;
      f.topple.step(dt);
      this.applyTilt(f);
      if (f.topple.landed && !wasLanded && !f.thudded) {
        f.thudded = true;
        const hx = f.state.x + f.state.dx * f.height * 0.85, hz = f.state.z + f.state.dz * f.height * 0.85;
        this.soundAt(f.state.kind, hx, hz, 0.6, true);
        this.burst(f.state.kind, hx, this.groundY(hx, hz), hz, f.state.dx, f.state.dz);
      }
    }
    for (const b of [...this.bending.values()]) {
      const done = b.bend.step(dt);
      if (b.tree) this.trees.setBent(b.key, b.dx, b.dz, Math.max(0.001, b.bend.angle));
      else this.editor.setTilt(b.key, b.dx, b.dz, Math.max(0.001, b.bend.angle));
      if (done) {
        this.bending.delete(b.key);
        if (b.tree) this.trees.setBent(b.key, b.dx, b.dz, 0);
        else this.editor.setTilt(b.key, b.dx, b.dz, 0);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const pos = p.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let j = 0; j < pos.count; j++) {
        p.vel[j * 3 + 1] -= 5.5 * dt;
        pos.setXYZ(j, pos.getX(j) + p.vel[j * 3] * dt,
          Math.max(this.groundY(pos.getX(j), pos.getZ(j)) + 0.03, pos.getY(j) + p.vel[j * 3 + 1] * dt),
          pos.getZ(j) + p.vel[j * 3 + 2] * dt);
      }
      pos.needsUpdate = true;
      (p.pts.material as THREE.PointsMaterial).opacity = Math.max(0, 0.95 * (1 - p.life / p.max));
      if (p.life >= p.max) {
        this.group.remove(p.pts);
        p.pts.geometry.dispose();
        (p.pts.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      }
    }
    this.restoreT -= dt;
    if (this.restoreT <= 0) {
      this.restoreT = 4;
      const now = Date.now();
      for (const f of [...this.falling.values()]) {
        if (!f.topple.resting) continue;
        // the editor moved or removed it while it lay there: it is not fallen any more
        if (!f.tree) {
          const pose = this.editor.breakablePose(f.state.key);
          if (pose && Math.hypot(pose.x - f.state.x, pose.z - f.state.z) > 0.6) { this.restore(f.state.key); continue; }
          // its hero area / model may have loaded after the fall arrived:
          // lay it down now that the object exists
          if (pose && !this.editor.isTilted(f.state.key)) this.applyTilt(f);
        }
        let nearest = Infinity;
        for (const p of players) nearest = Math.min(nearest, Math.hypot(p.x - f.state.x, p.z - f.state.z));
        if (restoreDue(f.state, now, nearest)) this.restore(f.state.key);
      }
    }
  }
}

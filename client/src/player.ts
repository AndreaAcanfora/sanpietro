import * as THREE from 'three';

export interface Ground {
  heightAt(x: number, z: number): number;
  /** walls and railings: corrected (x, z) for a walker with feet at feet, coming from (px, pz) */
  collide?(x: number, z: number, feet: number, px: number, pz: number): [number, number];
  /** first obstacle on the line (0..1), for the camera */
  ray?(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number;
}

const EYE = 1.7;
const GRAVITY = 9.81;

/** First-person walker with an optional free-fly mode. */
export class Player {
  pos = new THREE.Vector3();
  yaw = 0;    // radians, 0 = looking north (-z)
  pitch = 0;
  fly = false;
  private vy = 0;
  private onGround = false;
  private keys = new Set<string>();
  locked = false;
  /** touch joystick: x right, y down, each -1..1 (touch.ts) */
  stick = { x: 0, y: 0 };

  /** virtual key from the touch buttons */
  press(code: string, on: boolean) { if (on) this.keys.add(code); else this.keys.delete(code); }

  constructor(private camera: THREE.PerspectiveCamera, private ground: Ground, private dom: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing in the places search
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.toggleFly();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.dom; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.5, 1.5);
    });
  }

  toggleFly() {
    this.fly = !this.fly;
    this.vy = 0;
  }

  place(x: number, z: number, yaw = this.yaw, y?: number) {
    this.pos.set(x, y ?? this.ground.heightAt(x, z) + EYE, z);
    if (this.pos.y < EYE) this.pos.y = EYE;
    this.yaw = yaw;
    this.vy = 0;
  }

  update(dt: number) {
    const k = this.keys;
    if (!Number.isFinite(this.pos.y)) this.pos.y = Math.max(this.ground.heightAt(this.pos.x, this.pos.z), 0) + EYE;
    // arrow keys look around as well (no mouse needed)
    if (k.has('ArrowLeft')) this.yaw += dt * 1.6;
    if (k.has('ArrowRight')) this.yaw -= dt * 1.6;
    if (k.has('ArrowUp')) this.pitch = Math.min(this.pitch + dt * 1.2, 1.5);
    if (k.has('ArrowDown')) this.pitch = Math.max(this.pitch - dt * 1.2, -1.5);

    const amount = Math.min(Math.hypot(this.stick.x, this.stick.y), 1);
    const fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) - this.stick.y;
    const side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + this.stick.x;
    // joystick: speed grows with how far it is pushed, running at the rim
    const run = k.has('ShiftLeft') || k.has('ShiftRight') || amount > 0.92;
    const scale = amount > 0 && !k.has('KeyW') && !k.has('KeyS') && !k.has('KeyA') && !k.has('KeyD') ? Math.max(amount, 0.3) : 1;
    const speed = (this.fly ? (run ? 180 : 40) : (run ? 9 : 3.2)) * scale;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward = (-sin(yaw), -cos(yaw)) in x/z, right = (cos(yaw), -sin(yaw))
    let mx = -sy * fwd + cy * side;
    let mz = -cy * fwd - sy * side;
    const l = Math.hypot(mx, mz);
    if (l > 0) { mx /= l; mz /= l; }

    if (this.fly) {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      this.pos.x += (mx * (fwd !== 0 ? cp : 1)) * speed * dt;
      this.pos.z += (mz * (fwd !== 0 ? cp : 1)) * speed * dt;
      this.pos.y += (fwd * sp + ((k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0))) * speed * dt;
      const g = Math.max(this.ground.heightAt(this.pos.x, this.pos.z), 0) + 1;
      if (this.pos.y < g) this.pos.y = g;
    } else {
      // in steps of at most 10 cm: a run (9 m/s) or a slow frame must not jump over a wall line in one go
      const total = speed * dt * (l > 0 ? 1 : 0);
      const steps = Math.max(1, Math.ceil(total / 0.1));
      for (let i = 0; i < steps; i++) {
        const px = this.pos.x, pz = this.pos.z;
        this.pos.x += (mx * total) / steps;
        this.pos.z += (mz * total) / steps;
        if (this.ground.collide) {
          [this.pos.x, this.pos.z] = this.ground.collide(this.pos.x, this.pos.z, this.pos.y - EYE, px, pz);
        }
      }
      const g = this.ground.heightAt(this.pos.x, this.pos.z);
      // swim at the surface when the ground is under the sea
      const floor = Math.max(g, -1.2) + EYE;
      if (k.has('Space') && this.onGround) { this.vy = 4.2; this.onGround = false; }
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= floor) {
        this.pos.y = floor;
        this.vy = 0;
        this.onGround = true;
      }
    }
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

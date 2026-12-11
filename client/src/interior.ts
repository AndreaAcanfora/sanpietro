import * as THREE from 'three';
import type { Models } from './models';
import type { Player } from './player';

/**
 * Entering a house: Via Caprera 51a (Danilo's ochre house). The two granite-framed doors by the
 * corner of the right facade (assets/src/houses/caprera.json, edge [6, 0], door centres at
 * s 1.55/2.86 m from corner vertex 6) lead into Danilo's room, modelled from his videos and
 * published as the interior model via_caprera_51a_interno, placed at y = 80 above the house and
 * drawn only while the player is inside. F (or the touch button, or X on a pad) by the doors
 * enters; F by the room's door leaves, back on the street in front of the doors. The room's floor
 * is a deck and its walls are collide segments with a bottom, both from the model's collide
 * shapes, so the walker stays in the room and passers-by below are unaffected.
 */
export const CAPRERA = {
  slug: 'via_caprera_51a_interno',
  // corner vertex 6 and the unit vector along the right facade towards vertex 0 (caprera.json)
  corner: [3329.87, -818.61] as const,
  along: [0.799, 0.602] as const,
  out: [-0.602, 0.799] as const,          // street side of the facade
  doorS: 2.2,                             // middle of the two doors, metres from the corner
  // the interior model placement (caprera_interior.json): origin, floor height, room size
  origin: [3325, -825] as const,
  floorY: 80,
  room: [13.53, 10.18] as const,
};

/** a point on the street in front of the doors, where the prompt shows and leaving puts you */
export function capreraDoorFront(): { x: number; z: number } {
  const [cx, cz] = CAPRERA.corner, [ux, uz] = CAPRERA.along, [nx, nz] = CAPRERA.out;
  return { x: cx + ux * CAPRERA.doorS + nx * 1.1, z: cz + uz * CAPRERA.doorS + nz * 1.1 };
}

/** where entering puts the player: just inside the room's east door, facing west into the room */
export function capreraSpawn(): { x: number; z: number; yaw: number; y: number } {
  return { x: CAPRERA.origin[0] + 12.3, z: CAPRERA.origin[1] + 1.4, yaw: Math.PI / 2, y: CAPRERA.floorY + 1.7 };
}

/** near enough to the doors (outside) or to the room's door (inside) to enter/leave */
export function capreraNear(pos: { x: number; y: number; z: number }, inside: boolean): boolean {
  if (inside) {
    const s = capreraSpawn();
    return Math.hypot(pos.x - s.x, pos.z - s.z) < 2.2 && Math.abs(pos.y - s.y) < 3;
  }
  const d = capreraDoorFront();
  return Math.hypot(pos.x - d.x, pos.z - d.z) < 2.6 && pos.y < CAPRERA.floorY - 10;
}

export class CapreraInterior {
  inside = false;
  private prompt: HTMLButtonElement;
  private lights: THREE.PointLight[] = [];
  private busy = false;

  constructor(private d: { player: Player; models: Models; scene: THREE.Scene; touch: boolean }) {
    this.prompt = document.createElement('button');
    this.prompt.id = 'interior-prompt';
    this.prompt.hidden = true;
    this.prompt.addEventListener('click', () => void this.interact());
    document.body.appendChild(this.prompt);
    // ceiling lights for the room, created now (adding lights later rebuilds shaders) at zero
    for (const [lx, lz] of [[3.5, 2.5], [7, 5], [11, 3], [11, 8]] as const) {
      const light = new THREE.PointLight(0xffe6c4, 0, 14, 1.6);
      light.position.set(CAPRERA.origin[0] + lx, CAPRERA.floorY + 2.45, CAPRERA.origin[1] + lz);
      d.scene.add(light);
      this.lights.push(light);
    }
    // F by the doors enters/leaves instead of toggling fly (player.ts listens on bubble)
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyF' || e.repeat || e.target instanceof HTMLInputElement) return;
      if (capreraNear(this.d.player.pos, this.inside)) {
        e.stopImmediatePropagation();
        void this.interact();
      }
    }, true);
  }

  /** per frame: the prompt by the doors, in or out */
  update(): void {
    const near = capreraNear(this.d.player.pos, this.inside);
    this.prompt.hidden = !near;
    if (near) {
      const key = this.d.touch ? '🚪' : '<kbd>F</kbd>';
      this.prompt.innerHTML = this.inside ? `${key} Esci in Via Caprera` : `${key} Entra in Via Caprera 51a`;
    }
  }

  /** F / X / touch button: enter when by the street doors, leave when by the room's door.
   *  True when the interior took it (main's pad handling falls through otherwise). */
  async interact(): Promise<boolean> {
    if (this.busy || !capreraNear(this.d.player.pos, this.inside)) return false;
    this.busy = true;
    try {
      if (this.inside) {
        const d = capreraDoorFront();
        this.inside = false;
        this.d.models.setShown(CAPRERA.slug, false);
        for (const l of this.lights) l.intensity = 0;
        // back on the street, facing the doors
        this.d.player.fly = false;
        this.d.player.place(d.x, d.z, Math.atan2(-CAPRERA.out[0], -CAPRERA.out[1]));
      } else {
        // load the room first (it streams in like every model; this waits for it)
        const m = this.d.models.models.find((mm) => mm.slug === CAPRERA.slug);
        if (!m) return false;
        await this.d.models.update(m.x, m.z);
        this.inside = true;
        this.d.models.setShown(CAPRERA.slug, true);
        for (const l of this.lights) l.intensity = 18;
        const s = capreraSpawn();
        this.d.player.fly = false;
        this.d.player.place(s.x, s.z, s.yaw, s.y);
        this.d.player.pitch = 0;
      }
      return true;
    } finally {
      this.busy = false;
    }
  }
}

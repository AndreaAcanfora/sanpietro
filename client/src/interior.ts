import * as THREE from 'three';
import { modelShapes, type Models } from './models';
import type { Colliders } from './colliders';
import type { Decks } from './decks';
import type { Player } from './player';

/**
 * Entering a house: Via Caprera 51a (Danilo's ochre house). The two granite-framed doors by the
 * corner of the right facade (assets/src/houses/caprera.json, edge [6, 0], door centres at
 * s 1.55/2.86 m from corner vertex 6) lead into Danilo's room, modelled from his videos and
 * published as the interior model via_caprera_51a_interno, placed at ground level inside the
 * house footprint (floor y = 17.619, the house model's ground height; it used to fly at y = 80)
 * and drawn only while the player is inside. F (or the touch button, or X on a pad) by the doors
 * enters; F by the room's door leaves, back on the street in front of the doors. The room is
 * larger than the footprint, so while inside the exterior house model is hidden and the interior's
 * deck/perimeter collision replaces the house outline collision (registered only while inside, so
 * the street outside is unaffected); leaving restores both.
 */
/** third-person camera distances (m): inside a building the view comes
 *  much closer to the character (Danilo), so walls/ceiling of a 3 m
 *  room do not swallow the camera; outdoors it goes back to normal */
export const CAM_DIST = { outdoor: 3.4, indoor: 1.9, aimed: 2.2, aimedIndoor: 1.6, dead: 4.6 } as const;
export function camDistFor(indoor: boolean, aimed: boolean, dead: boolean): number {
  if (dead) return CAM_DIST.dead;
  return aimed ? (indoor ? CAM_DIST.aimedIndoor : CAM_DIST.aimed)
               : (indoor ? CAM_DIST.indoor : CAM_DIST.outdoor);
}

export const CAPRERA = {
  slug: 'via_caprera_51a_interno',
  // corner vertex 6 and the unit vector along the right facade towards vertex 0 (caprera.json)
  corner: [3329.87, -818.61] as const,
  along: [0.799, 0.602] as const,
  out: [-0.602, 0.799] as const,          // street side of the facade
  doorS: 2.2,                             // middle of the two doors, metres from the corner
  // the interior model placement (caprera_interior.json): origin, floor height, room size
  origin: [3325, -825] as const,
  floorY: 17.619,   // house ground height (published via_caprera_51a y), not the sky
  room: [8.40, 4.24] as const,   // Planner 5D plan (Danilo's, about 29 m2): x from -1.53 (stanzino) to 8.40
  ceiling: 3.0,     // the ceiling's underside above the floor (Andrea; caprera_relayout.py H)
};

/** a point on the street in front of the doors, where the prompt shows and leaving puts you */
export function capreraDoorFront(): { x: number; z: number } {
  const [cx, cz] = CAPRERA.corner, [ux, uz] = CAPRERA.along, [nx, nz] = CAPRERA.out;
  return { x: cx + ux * CAPRERA.doorS + nx * 1.1, z: cz + uz * CAPRERA.doorS + nz * 1.1 };
}

/** where entering puts the player: just inside the door, past the leg-extension bench by the west wall,
 *  facing south-east: the rack and the sofa on the left, the TV ahead on the south wall, the pendulum and the
 *  spin bike's platform on the right (caprera_relayout.py, on Danilo's Planner plan) */
export function capreraSpawn(): { x: number; z: number; yaw: number; y: number } {
  return { x: CAPRERA.origin[0] + 1.85, z: CAPRERA.origin[1] + 0.85, yaw: -Math.PI * 0.78, y: CAPRERA.floorY + 1.7 };
}

/** near enough to the doors (outside) or to the room's door (inside) to enter/leave */
export function capreraNear(pos: { x: number; y: number; z: number }, inside: boolean): boolean {
  if (inside) {
    const s = capreraSpawn();
    return Math.hypot(pos.x - s.x, pos.z - s.z) < 2.2 && Math.abs(pos.y - s.y) < 3;
  }
  const d = capreraDoorFront();
  return Math.hypot(pos.x - d.x, pos.z - d.z) < 2.6 && Math.abs(pos.y - (CAPRERA.floorY + 1.7)) < 3;
}

export class CapreraInterior {
  inside = false;
  private prompt: HTMLButtonElement;
  private lights: THREE.PointLight[] = [];
  private busy = false;

  constructor(private d: { player: Player; models: Models; scene: THREE.Scene; touch: boolean;
    terrain: { colliders: Colliders; decks: Decks;
      setRoom?: (key: string, floors: { ring: [number, number][]; y: number }[] | null) => void };
    character?: { indoor: boolean; indoorCeilingY: number };
    /** what stays outside: hidden while inside. The house stands on a slope (the ground rises up to 0.9 m
     *  above the room's floor to the west) and the room is larger than its footprint, so terrain, paving,
     *  neighbouring buildings and street objects would come through the floor and the walls */
    outside?: () => THREE.Object3D[] }) {
    this.prompt = document.createElement('button');
    this.prompt.id = 'interior-prompt';
    this.prompt.hidden = true;
    this.prompt.addEventListener('click', () => void this.interact());
    document.body.appendChild(this.prompt);
    // ceiling lights for the room (just under the 3 m ceiling; the
    // visible plafoniere in the model sit at these spots), created now
    // (adding lights later rebuilds shaders) at zero intensity. Warm main
    // room, cooler bathroom, dimmer stanzino, plus a soft TV glow.
    const spots: [number, number, number, number, number][] = [
      // x, z, height, colour, intensity while inside
      [1.85, 1.75, 2.8, 0xffe2b8, 16], [4.15, 1.95, 2.8, 0xffe2b8, 15],
      [5.15, 3.05, 2.8, 0xffdfae, 15], [7.6, 3.05, 2.8, 0xe8f0ff, 13],
      [-0.55, 3.78, 2.6, 0xffd9a0, 8], [4.15, 3.75, 1.3, 0x9fc4e8, 5],
    ];
    for (const [lx, lz, lh, colour, power] of spots) {
      const light = new THREE.PointLight(colour, 0, 11, 1.7);
      light.position.set(CAPRERA.origin[0] + lx, CAPRERA.floorY + lh, CAPRERA.origin[1] + lz);
      light.userData.power = power;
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

  /** interior deck/perimeter collision only while inside; the house outline collision is
   *  suspended meanwhile (the room extends past the footprint), and restored on leaving */
  private setCollision(inside: boolean): void {
    const room = this.d.models.models.find((mm) => mm.slug === CAPRERA.slug);
    const house = this.d.models.models.find((mm) => mm.slug === 'via_caprera_51a');
    if (inside) {
      if (room) {
        const { segments, decks } = modelShapes(room);
        this.d.terrain.colliders.set(`model:${CAPRERA.slug}`, segments);
        this.d.terrain.decks.set(`model:${CAPRERA.slug}`, decks);
        // the room's floor is the ground in there: the hidden street outside would lift the player up to 0.9 m
        this.d.terrain.setRoom?.(CAPRERA.slug, decks.map((dk) => ({ ring: dk.ring, y: dk.y ?? CAPRERA.floorY })));
      }
      this.d.terrain.colliders.remove('model:via_caprera_51a');
    } else {
      this.d.terrain.colliders.remove(`model:${CAPRERA.slug}`);
      this.d.terrain.decks.remove(`model:${CAPRERA.slug}`);
      this.d.terrain.setRoom?.(CAPRERA.slug, null);
      if (house) this.d.terrain.colliders.set('model:via_caprera_51a', modelShapes(house).segments);
    }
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
        if (this.d.character) this.d.character.indoor = false;   // normal outdoor camera again
        this.setCollision(false);
        this.d.models.setShown(CAPRERA.slug, false);
        this.d.models.setShown('via_caprera_51a', true);
        for (const o of this.d.outside?.() ?? []) o.visible = true;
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
        if (this.d.character) {   // closer camera inside the building (Danilo)
          this.d.character.indoor = true;
          this.d.character.indoorCeilingY = CAPRERA.floorY + CAPRERA.ceiling;
        }
        this.setCollision(true);
        this.d.models.setShown(CAPRERA.slug, true);
        this.d.models.setShown('via_caprera_51a', false);   // exterior shell would occlude the room
        for (const o of this.d.outside?.() ?? []) o.visible = false;
        for (const l of this.lights) l.intensity = l.userData.power as number;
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

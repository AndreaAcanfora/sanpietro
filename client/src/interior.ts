import * as THREE from 'three';
import { modelShapes, type Models } from './models';
import type { Colliders } from './colliders';
import type { Decks } from './decks';
import type { Player } from './player';
import type { CarHands } from './anims';
import { audioOut } from './audiosettings';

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

/** Activity cameras (Danilo): squatting and sitting are framed from in front-side, inside the room,
 *  so the whole character (and the barbell / red sofa) stays in shot instead of the close indoor
 *  orbit behind him clipping the diagonal wall. Sofa first person is his seated eyes towards the TV. */
export type CapreraCam = 'bench' | 'sofa' | 'sofaFirst' | 'pullup' | 'bike' | null;
/** the room's inner outline (local, caprera_interior.json collide poly): activity cameras are
 *  pulled towards their target until inside it with a margin, so orbiting never puts the
 *  camera through the diagonal wall, the south wall or the ceiling (Danilo) */
const ROOM_POLY: [number, number][] = [[0.321, 0.05], [3.274, 0.05], [3.778, 0.256], [4.872, 0.654],
  [6.703, 1.352], [8.352, 2.15], [8.339, 4.177], [0.439, 4.193], [-1.484, 4.193], [-1.484, 3.364],
  [0.489, 3.364], [0.489, 0.349]];
function camInRoom(cam: [number, number, number], target: [number, number, number]):
  [number, number, number] {
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = ROOM_POLY.length - 1; i < ROOM_POLY.length; j = i++) {
      const [xi, zi] = ROOM_POLY[i], [xj, zj] = ROOM_POLY[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      const dx = xj - xi, dz = zj - zi, L2 = dx * dx + dz * dz;
      const t = L2 ? Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / L2)) : 0;
      if (Math.hypot(x - (xi + t * dx), z - (zi + t * dz)) < 0.15) return false;   // wall margin
    }
    return c;
  };
  const lx = cam[0] - CAPRERA.origin[0], lz = cam[2] - CAPRERA.origin[1];
  if (inside(lx, lz)) return cam;
  let lo = 0, hi = 1;   // target is inside: binary-search the pull-in along target->cam
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inside(lx * mid + (target[0] - CAPRERA.origin[0]) * (1 - mid),
               lz * mid + (target[2] - CAPRERA.origin[1]) * (1 - mid))) lo = mid; else hi = mid;
  }
  return [target[0] + (cam[0] - target[0]) * lo, cam[1],
          target[2] + (cam[2] - target[2]) * lo];
}
/** orbit camera round a target: yaw kept to a sector round the default view (the open side of
 *  the room), pitch clamped, pulled inside the room outline (Danilo: movable view, no wall clip) */
function orbitCam(target: [number, number, number], dist: number, yaw0: number, pitch0: number,
  view: { yaw: number; pitch: number } | undefined, sector: number,
  pitchMin: number, pitchMax: number): { cam: [number, number, number]; target: [number, number, number] } {
  let dyaw = (view?.yaw ?? yaw0) - yaw0;
  dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  const yaw = yaw0 + Math.min(sector, Math.max(-sector, dyaw));
  const pitch = Math.min(pitchMax, Math.max(pitchMin, view?.pitch ?? pitch0));
  const cp = Math.cos(pitch);
  const look: [number, number, number] = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  const cam: [number, number, number] = [
    target[0] - look[0] * dist,
    Math.min(CAPRERA.floorY + CAPRERA.ceiling - 0.3, Math.max(CAPRERA.floorY + 0.4, target[1] - look[1] * dist)),
    target[2] - look[2] * dist];
  return { cam: camInRoom(cam, target), target };
}
/** default orbit views when mounting (interior.ts sets the player's yaw/pitch to these) */
export const ACTIVITY_VIEW = {
  pullup: { yaw: -2.63, pitch: -0.12 },   // north-west in the open room, whole hang in frame
  bike: { yaw: 2.26, pitch: -0.22 },      // north-east side-on to rider and bike
} as const;
export function capreraCamPose(mode: Exclude<CapreraCam, null>,
  pos: { x: number; y: number; z: number }, heading: number,
  view?: { yaw: number; pitch: number }):
  { cam: [number, number, number]; target: [number, number, number] } {
  const feet = pos.y - 1.7;
  const fwd: [number, number] = [-Math.sin(heading), -Math.cos(heading)];
  if (mode === 'sofaFirst') {
    // seated eyes: cushion top 0.64 m + seated torso, a touch forward of the hips, towards the TV
    const eye: [number, number, number] = [pos.x + fwd[0] * 0.1, CAPRERA.floorY + 1.47, pos.z + fwd[1] * 0.1];
    return { cam: eye, target: [eye[0] + fwd[0] * 3, eye[1] - 0.15, eye[2] + fwd[1] * 3] };
  }
  if (mode === 'pullup') {
    // hangs facing the south wall bar; camera anchored to the floor (not the moving body, so a
    // repetition does not lift the view), orbit sector on the open north-west side (Danilo)
    const target: [number, number, number] = [pos.x, CAPRERA.floorY + 1.6, pos.z];
    return orbitCam(target, 3.16, ACTIVITY_VIEW.pullup.yaw, ACTIVITY_VIEW.pullup.pitch, view, 0.85, -0.45, 0.1);
  }
  if (mode === 'bike') {
    // side-on to the spin bike from the open middle of the room, orbit sector round that view
    const target: [number, number, number] = [pos.x + fwd[0] * 0.3, CAPRERA.floorY + 1.02, pos.z + fwd[1] * 0.3];
    return orbitCam(target, 3.05, ACTIVITY_VIEW.bike.yaw, ACTIVITY_VIEW.bike.pitch, view, 0.85, -0.5, 0.05);
  }
  if (mode === 'sofa') {
    // mobile view while seated (Danilo): default in front over the rug seeing him facing the TV;
    // the sector stops short of behind-the-sofa (the diagonal wall is there) and the room
    // outline pull-in keeps every orbit angle inside, never through a wall or the ceiling
    const target: [number, number, number] = [pos.x, feet + 0.72, pos.z];
    return orbitCam(target, 2.3, heading + Math.PI, -0.04, view, 2.0, -0.35, 0.55);
  }
  // bench press: mobile orbit, default diagonal from the foot-west side (the rack stands
  // turned along the diagonal, so the bench axis is too: BENCH; dead side-on looks along the
  // bar and the near plate hides the body), whole supine body, bench and both plate ends in
  // frame; west sector + room outline, never wall/sofa/ceiling (Danilo: seen badly, in the wall)
  const target: [number, number, number] = [CAPRERA.origin[0] + BENCH.centre[0],
    CAPRERA.floorY + 0.62, CAPRERA.origin[1] + BENCH.centre[1]];
  return orbitCam(target, 2.6, heading + Math.PI / 2 + 0.5, -0.16, view, 1.15, -0.5, 0.05);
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
    return Math.hypot(pos.x - s.x, pos.z - s.z) < 1.3   // by the door/spawn, not mid-room && Math.abs(pos.y - s.y) < 3;
  }
  const d = capreraDoorFront();
  return Math.hypot(pos.x - d.x, pos.z - d.z) < 2.6 && Math.abs(pos.y - (CAPRERA.floorY + 1.7)) < 3;
}


/** --- Danilo's room improvements (all of them, 12 December 2026) -------------------------------
 * Daylight shaft + semi-open curtains at the diagonal window over the rack, a bathroom mirror
 * with a fake reflection and LED frame, the TV on with an animated picture and procedural
 * ambient audio (WebAudio, no external media), interactables (sit on the red sofa, bench-press in
 * the rack, pedal the spin bike, light the burners, toggle the TV sound) on the same
 * F / touch / pad-X prompt as the door, and automatic first person in the tight stanzino and
 * bathroom. Everything is client-side overlay geometry at the model's own coordinates
 * (caprera_relayout.py); the Planner footprint, proportions, height and layout Danilo
 * approved are untouched. Local coordinates below are metres from CAPRERA.origin, floor = 0. */
export type CapreraZone = 'room' | 'stanzino' | 'bathroom';
export function capreraZone(pos: { x: number; z: number }): CapreraZone {
  const lx = pos.x - CAPRERA.origin[0], lz = pos.z - CAPRERA.origin[1];
  if (lx < 0.44 && lz > 3.25) return 'stanzino';       // the alcove off the west wall's south end
  if (lx > 6.88) return 'bathroom';                    // east of the plant partition
  return 'room';
}

export interface CapreraSpot {
  id: 'sofa' | 'rack' | 'bike' | 'pullup' | 'burners' | 'tv';
  /** where the prompt triggers (local), and how close you must be */
  at: [number, number]; radius: number;
  label: string; activeLabel?: string;
  /** where using it puts you (local), facing heading; exit puts you back clear of the furniture */
  use?: { at: [number, number]; heading: number; exit: [number, number]; exitHeading?: number; lift?: number };
}
export const CAPRERA_SPOTS: CapreraSpot[] = [
  { id: 'sofa', at: [4.91, 2.30], radius: 1.5, label: 'Siediti sul divano rosso', activeLabel: 'Alzati dal divano · clic/R2/◎: prima/terza persona · guarda intorno col mouse',
    // CENTRE seat cushion of the relayout model, measured in the GLB (E01_divano_cuscino_seduta_2
    // centroid 5.29,1.27, top 0.64 m; the three cushions run 4.57,0.99 / 5.29,1.27 / 6.03,1.52 along
    // the diagonal — he was sitting in the corner on the south armrest, Danilo). Hips a touch
    // towards the backrest from the cushion centre, facing the TV square-on to the diagonal sofa;
    // lift 0.22 puts the seated hips on the cushion, not in it, the backrest or the wall behind
    use: { at: [5.32, 1.19], heading: 2.85, exit: [4.91, 2.30], lift: 0.22 } },
  { id: 'rack', at: [3.35, 2.05], radius: 1.15, label: 'Panca piana nel rack', activeLabel: 'Rimetti il bilanciere · clic/R2/◎: una ripetizione · guarda intorno col mouse',
    // the rack stands turned along the diagonal (caprera_relayout.py on_wall): the D08 cushion
    // runs head end (3.49,0.78) to foot end (3.12,1.76), top y 0.505, axis (-0.351,0.936) —
    // NOT axis-aligned (the old pose lay across it diagonally, Danilo: bench badly done).
    // He lies supine along that axis, back flat, crown AT the head end never beyond it:
    // hips (3.24,1.44) put the crown at the head end (measured on the rig), shoulders under the bar,
    // feet planted past the foot end; lift -0.35 puts hips/back on the bench top, not in it
    use: { at: [3.236, 1.444], heading: 2.783, exit: [2.72, 2.18], exitHeading: -0.6, lift: -0.35 } },
  { id: 'pullup', at: [2.60, 3.02], radius: 0.78, label: 'Appenditi alla sbarra (trazioni)',
    activeLabel: 'Scendi dalla sbarra · clic/R2/◎: una trazione',
    // the wall pull-up bar C06 opposite the rack, as baked in the model (x 2.21..2.98, y 2.46,
    // z 3.61, brackets to the south wall): hang under its centre facing the wall; the lift puts
    // the overhead hands on the bar (reach ~2.30 m) with the feet clear of the floor. The prompt
    // stands just north of the bar, clear of the bike's prompt to the west (Danilo: it had vanished)
    use: { at: [2.60, 3.61], heading: Math.PI, exit: [2.60, 2.92], exitHeading: 0, lift: 0.72 } },
  { id: 'bike', at: [1.72, 3.08], radius: 0.82, label: 'Sali sulla cyclette (allenamento)',
    activeLabel: 'Scendi dalla cyclette · clic/R2/◎ ripetuto: accelera la pedalata',
    // on the saddle as baked in the model (C03 sella x 1.73..2.06, top y 1.13, z 3.71..3.88),
    // facing west to the handlebar (x 1.24..1.39, y 1.23) over the crank (x 1.54, y 0.45) and
    // flywheel (x 1.21): butt on the saddle, face and hands to the handlebar, not reversed
    // (Danilo). The pedal clip drops the hips 0.34 m, so the lift sits them on the saddle top
    // hips at the saddle's front half and a touch lower, so the hands really reach the
    // handlebar grips (measured: at 1.88/lift 0.64 the palms stopped 0.17 m short of them)
    // dismount onto clear floor east of the platform (Danilo: he got stuck among the objects:
    // the old exit 1.88,3.02 is inside the platform/bike collision box 0.80..2.11 x 2.97..4.17
    // and the pendulum box; 2.52,2.70 is clear of platform, pendulum, rack, sofa and TV boxes)
    use: { at: [1.80, 3.79], heading: Math.PI / 2, exit: [2.52, 2.70], exitHeading: -Math.PI / 2, lift: 0.58 } },
  { id: 'burners', at: [-0.55, 3.8], radius: 1.1, label: 'Accendi i fornelli', activeLabel: 'Spegni i fornelli' },
  { id: 'tv', at: [4.8, 3.45], radius: 1.4, label: 'Audio TV / palestra: accendi o spegni' },
];
export function capreraSpots(pos: { x: number; z: number }): CapreraSpot[] {
  const lx = pos.x - CAPRERA.origin[0], lz = pos.z - CAPRERA.origin[1];
  return CAPRERA_SPOTS
    .map((spot) => ({ spot, d: Math.hypot(lx - spot.at[0], lz - spot.at[1]) }))
    .filter(({ spot, d }) => d < spot.radius)
    .sort((a, b) => a.d - b.d)
    .map(({ spot }) => spot);
}
export function capreraSpot(pos: { x: number; z: number }): CapreraSpot | null {
  return capreraSpots(pos)[0] ?? null;
}
/** cycling the choice when several prompts overlap (sbarra + cyclette, Danilo): nearest first,
 *  Q / D-pad sideways moves the selection, F / X / tapping its button uses the selected one */
export function capreraCycleSpot(spots: CapreraSpot[], selectedId: string | null): CapreraSpot | null {
  if (!spots.length) return null;
  const i = spots.findIndex((s) => s.id === selectedId);
  return spots[(i + 1) % spots.length];
}
/** what pressing exit does in each activity state (Danilo: it must always get him off the
 *  equipment, never be discarded because a repetition is running) */
export function capreraExitAction(id: string, rackT = 0, rerackT = -1): 'stop' | 'rerack' | 'wait' {
  if (id !== 'rack') return 'stop';            // pull-up hang/mid-rep, bike any cadence, sofa: off now
  if (rerackT >= 0) return 'wait';             // already putting the bar back: let that finish
  return rackT >= BENCH.grip ? 'rerack' : 'stop';   // holding it (ready/mid-rep): rerack; still gripping: let go
}

/** flat bench press in the rack (Danilo, instead of the squat: the bench is already there):
 *  lie supine along the D08 cushion, grip the racked bar over the head end, unrack it over
 *  the chest, one repetition per shoot press (down to the chest, press up), rerack and stand
 *  on exit. The rack/bench/bar are turned with the diagonal wall (relayout matrix: local +z
 *  -> (-0.351,0.936), local +x -> (0.936,0.351)), so every point below is in the room frame
 *  along that axis — axis-aligned coordinates lay him across the bench (Danilo). `s` is metres
 *  along the bench axis from the shoulders, positive towards the feet. */
export const BENCH = { benchTop: 0.505,
  axis: [-0.3509481, 0.9363949] as const,        // head end -> foot end
  barAxis: [0.9363949, 0.3509481] as const,      // along the barbell, towards his left hand
  centre: [3.300, 1.270] as const,               // cushion centre (D08, top 0.505)
  headEnd: [3.485, 0.779] as const, footEnd: [3.117, 1.761] as const,
  hips: [3.236, 1.444] as const,                 // crown at the head end, measured on the rig
  shoulder: [3.412, 0.976] as const,             // under the unracked bar
  rack: [3.428, 0.932] as const,                 // D02 bar centre on the supports
  // topY/chestY/handHalf from the rig's real reach (shoulder y 0.56 on the bench, arm ~0.45 m
  // on the shortest character): at topY 1.16 with a 0.84 m grip the palms hung 0.2 m under
  // the bar; 0.96 / 0.68 m grip keeps hands closed on it through the repetition (Danilo)
  rackY: 1.12, topY: 0.96, chestY: 0.78, sRack: -0.05, sTop: 0, sChest: 0.06,
  grip: 0.5, out: 1.5, cycle: 2.0, rerack: 1.4, handHalf: 0.34,
  barYaw: -0.358 } as const;                     // overlay barbell rotation.y onto the bar axis
const benchCentre = (y: number, sAlong: number) => ({
  x: BENCH.shoulder[0] + BENCH.axis[0] * sAlong, y,
  z: BENCH.shoulder[1] + BENCH.axis[1] * sAlong });
export function capreraBenchAt(t: number, repT: number | null = null):
  { phase: 'grip' | 'unrack' | 'ready' | 'rep'; x: number; y: number; z: number } {
  const ease = (u: number) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
  if (t < BENCH.grip) return { phase: 'grip', x: BENCH.rack[0], y: BENCH.rackY, z: BENCH.rack[1] };
  if (t < BENCH.out) {
    const u = ease((t - BENCH.grip) / (BENCH.out - BENCH.grip));
    return { phase: 'unrack', ...benchCentre(BENCH.rackY + (BENCH.topY - BENCH.rackY) * u,
      BENCH.sRack + (BENCH.sTop - BENCH.sRack) * u) };
  }
  // holding it over the chest: no automatic repetitions, one per shoot press (Danilo)
  if (repT === null || repT >= BENCH.cycle) return { phase: 'ready', ...benchCentre(BENCH.topY, BENCH.sTop) };
  const d = 0.5 - 0.5 * Math.cos((repT / BENCH.cycle) * Math.PI * 2);
  // down to the chest (a touch towards the feet, lower chest), press back up over the shoulders
  return { phase: 'rep', ...benchCentre(BENCH.topY - (BENCH.topY - BENCH.chestY) * d,
    BENCH.sTop + (BENCH.sChest - BENCH.sTop) * d) };
}
/** reracking from wherever the bar is (ready or mid-repetition) back onto the supports */
export function capreraBenchRerackAt(u: number, from: { x: number; y: number; z: number }):
  { x: number; y: number; z: number } {
  const c = Math.min(1, Math.max(0, u)), e = c * c * (3 - 2 * c);
  return { x: from.x + (BENCH.rack[0] - from.x) * e, y: from.y + (BENCH.rackY - from.y) * e,
    z: from.z + (BENCH.rack[1] - from.z) * e };
}
/** where the hands grip the bench bar (local): shoulder-width on the bar itself along its real
 *  (diagonal) axis, so the IK palms close on it and hands and bar move together (Danilo) */
export function capreraBenchHands(bar: { x: number; y: number; z: number }):
  { left: [number, number, number]; right: [number, number, number] } {
  const [ax, az] = BENCH.barAxis;
  return { left: [bar.x + ax * BENCH.handHalf, bar.y, bar.z + az * BENCH.handHalf],
    right: [bar.x - ax * BENCH.handHalf, bar.y, bar.z - az * BENCH.handHalf] };
}

/** pull-ups on the wall bar (Danilo): hang still until the shoot button asks for one repetition,
 *  chin over the bar and back down under control; `lift` is the body height above the floor. */
export const PULLUP = { barY: 2.46, hangLift: 0.72, rise: 0.42, cycle: 1.8 } as const;
// hangLift 0.72, measured on the rig (shoulder ~1.30 m standing, arm ~0.45 m on the shortest
// character): at 0.42 the IK palms stopped 0.28 m under the 2.46 m bar — hanging without
// contact (Danilo). At 0.72 the hands close on the bar hanging and through the rep, feet
// hang clear, chin reaches the bar at the top, crown stays under the 3 m ceiling
/** where the hands grip the bar (Danilo: hands hanging on the bar, not floating): the bar
 *  C06_barra_trazioni as baked (x 2.21..2.98, y 2.44..2.48, z 3.60..3.63), palms facing the
 *  wall (overhand), thumbs towards the middle; interior.ts feeds these to the animator's
 *  two-bone hand IK + finger grip every frame while hanging / doing a repetition */
export function capreraPullupHands(): { left: [number, number, number]; right: [number, number, number] } {
  return { left: [2.88, PULLUP.barY, 3.615], right: [2.32, PULLUP.barY, 3.615] };
}
export function capreraPullupAt(repT: number | null):
  { phase: 'hang' | 'rep'; lift: number } {
  if (repT === null || repT >= PULLUP.cycle) return { phase: 'hang', lift: PULLUP.hangLift };
  const d = 0.5 - 0.5 * Math.cos((repT / PULLUP.cycle) * Math.PI * 2);
  return { phase: 'rep', lift: PULLUP.hangLift + PULLUP.rise * d };
}

/** spin-bike workout (Danilo): every shoot-button press pushes the cadence up, it coasts down
 *  when he stops pressing; the pedal clip and the bike's flywheel follow the cadence. */
export const BIKE = { maxRpm: 140, pressBoost: 24, coast: 0.45, clipRpm: 55 } as const;
export function capreraBikeCadence(rpm: number, dt: number, presses = 0): number {
  const pushed = Math.min(BIKE.maxRpm, Math.max(0, rpm) + BIKE.pressBoost * Math.max(0, presses));
  return pushed * Math.exp(-BIKE.coast * Math.max(0, dt));
}
/** pedal-clip playback rate for a cadence (the clip as built is one revolution per 1.1 s) */
export function capreraPedalRate(rpm: number): number {
  return Math.min(3, Math.max(0, rpm) / BIKE.clipRpm);
}

/** where the hands grip the spin bike's handlebar (local): the C03_manubrio grips as baked
 *  (x 1.24..1.34, y 1.23, z 3.70 / 3.88), palms down on them — contact, not hovering (Danilo) */
export function capreraBikeHands():
  { left: [number, number, number]; right: [number, number, number] } {
  return { left: [1.287, 1.23, 3.882], right: [1.287, 1.23, 3.698] };
}

export type CapreraExerciseId = 'rack' | 'pullup' | 'bike';
export const EXERCISE = {
  rack: { loads: [40, 60, 80, 100], target: 10 },
  pullup: { loads: [0, 5, 10, 15, 20], target: 8 },
  bike: { loads: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], target: 50 },
} as const;
export function capreraAdjustLoad(id: CapreraExerciseId, load: number, delta: number): number {
  const loads = EXERCISE[id].loads as readonly number[];
  const i = Math.max(0, loads.indexOf(load));
  return loads[Math.min(loads.length - 1, Math.max(0, i + Math.sign(delta)))];
}
export function capreraExerciseStats(id: CapreraExerciseId, load: number, reps: number,
  target: number, rpm = 0): { load: string; reps: string; done: boolean } {
  const done = reps >= target;
  return {
    load: id === 'bike' ? `Liv. ${load}` : id === 'pullup' ? (load ? `Corpo +${load} kg` : 'Corpo libero') : `${load} kg`,
    reps: id === 'bike' ? `${Math.floor(reps)}/${target} giri · ${Math.round(rpm)} rpm` : `${reps}/${target} rip.${done ? ' ✓' : ''}`,
    done,
  };
}

const local = (x: number, y: number, z: number) =>
  new THREE.Vector3(CAPRERA.origin[0] + x, CAPRERA.floorY + y, CAPRERA.origin[1] + z);

/** the overlay effects group: built once, shown only while inside */
function buildEffects(): {
  group: THREE.Group; tvCanvas: HTMLCanvasElement; flames: THREE.Mesh[];
  flameLight: THREE.PointLight; mirrorLed: THREE.MeshStandardMaterial; barbell: THREE.Group; loadPlates: THREE.Mesh[];
} {
  const group = new THREE.Group();
  group.visible = false;

  // -- daylight: a soft shaft from the diagonal window (over the rack, x 3.13..4.20, y 1.38..2.41,
  //    z 0.02..0.58) falling into the room, plus semi-open dark curtains gathered at its sides
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0xfff2cf, transparent: true, opacity: 0.13,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const winA = local(3.2, 2.35, 0.08), winB = local(4.12, 2.35, 0.52);
  const winC = local(4.12, 1.45, 0.52), winD = local(3.2, 1.45, 0.08);
  const drop = new THREE.Vector3(0.55, -1.45, 1.65);   // sunlight falls south-east onto the floor
  const shaftGeo = new THREE.BufferGeometry();
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) =>
    [a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]);
  shaftGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    ...quad(winA, winB, winB.clone().add(drop), winA.clone().add(drop)),
    ...quad(winD, winC, winC.clone().add(drop), winD.clone().add(drop)),
    ...quad(winA, winD, winD.clone().add(drop), winA.clone().add(drop)),
    ...quad(winB, winC, winC.clone().add(drop), winB.clone().add(drop)),
  ], 3));
  shaftGeo.computeVertexNormals();
  group.add(new THREE.Mesh(shaftGeo, shaftMat));
  const sunPatch = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.9),
    new THREE.MeshBasicMaterial({ color: 0xffedb8, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  sunPatch.rotation.set(-Math.PI / 2, 0, 0.45);
  sunPatch.position.copy(local(4.05, 0.012, 2.05));
  group.add(sunPatch);
  const curtainMat = new THREE.MeshStandardMaterial({ color: 0x2e2a33, roughness: 0.95, side: THREE.DoubleSide });
  for (const side of [0, 1]) {
    const geo = new THREE.PlaneGeometry(0.34, 1.25, 12, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 42) * 0.035);   // gathered folds
    geo.computeVertexNormals();
    const curtain = new THREE.Mesh(geo, curtainMat);
    const t = side === 0 ? 0.06 : 0.94;
    curtain.position.copy(winA.clone().lerp(winB, t)).add(new THREE.Vector3(0.03, -0.55, 0.1));
    curtain.rotation.y = -Math.atan2(winB.z - winA.z, winB.x - winA.x);
    group.add(curtain);
  }

  // -- TV on: an animated picture (canvas, redrawn a few times a second) just in front of the
  //    screen mesh (x 4.14..5.43, y 0.94..1.70, z 4.10, facing north into the room)
  const tvCanvas = document.createElement('canvas');
  tvCanvas.width = 256; tvCanvas.height = 144;
  const tvTex = new THREE.CanvasTexture(tvCanvas);
  tvTex.colorSpace = THREE.SRGBColorSpace;
  const tv = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.71),
    new THREE.MeshBasicMaterial({ map: tvTex }));
  tv.position.copy(local(4.785, 1.32, 4.085));
  tv.rotation.y = Math.PI;
  group.add(tv);

  // -- bathroom mirror (x 8.32, y 1.12..2.18, z 2.80..3.19, facing west): a fake reflection
  //    (soft gradient, the room's shapes blurred in) inside an LED frame that glows
  const mc = document.createElement('canvas'); mc.width = 128; mc.height = 256;
  const mg = mc.getContext('2d')!;
  const grad = mg.createLinearGradient(0, 0, 128, 256);
  grad.addColorStop(0, '#cfdde6'); grad.addColorStop(0.55, '#93a7b4'); grad.addColorStop(1, '#6d818f');
  mg.fillStyle = grad; mg.fillRect(0, 0, 128, 256);
  mg.globalAlpha = 0.35; mg.fillStyle = '#e8f2f8';
  mg.beginPath(); mg.ellipse(42, 70, 30, 46, 0.3, 0, Math.PI * 2); mg.fill();   // window light blob
  mg.globalAlpha = 0.28; mg.fillStyle = '#7a4a52';
  mg.fillRect(58, 150, 62, 70);                                                  // warm shapes opposite
  mg.globalAlpha = 0.5; mg.fillStyle = '#ffffff';
  mg.save(); mg.translate(64, 128); mg.rotate(-0.5); mg.fillRect(-90, -118, 34, 236); mg.restore();
  const mirrorTex = new THREE.CanvasTexture(mc);
  mirrorTex.colorSpace = THREE.SRGBColorSpace;
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 1.0),
    new THREE.MeshBasicMaterial({ map: mirrorTex }));
  mirror.position.copy(local(8.305, 1.65, 2.995));
  mirror.rotation.y = -Math.PI / 2;
  group.add(mirror);
  const mirrorLed = new THREE.MeshStandardMaterial({ color: 0xf4fbff, emissive: 0xd8ecff, emissiveIntensity: 1.6 });
  for (const [w, h, dy, dz] of [[0.02, 1.08, 0, -0.21], [0.02, 1.08, 0, 0.21],
                                [0.44, 0.02, 0.54, 0], [0.44, 0.02, -0.54, 0]] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.015, h === 0.02 ? 0.02 : h, w === 0.02 ? 0.02 : w), mirrorLed);
    bar.position.copy(local(8.3, 1.65 + dy, 2.995 + dz));
    group.add(bar);
  }

  // -- burner flames (stanzino hob, x -1.47..-1.06, z 3.69..4.16, top y 1.02): blue cones, lit on demand
  const flames: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false });
  for (const [fx, fz] of [[-1.36, 3.82], [-1.17, 3.82], [-1.36, 4.03], [-1.17, 4.03]] as const) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 10), flameMat);
    flame.position.copy(local(fx, 1.1, fz));
    flame.visible = false;
    flames.push(flame); group.add(flame);
  }
  const flameLight = new THREE.PointLight(0x6fb2ff, 0, 2.2, 1.8);
  flameLight.position.copy(local(-1.26, 1.3, 3.92));
  group.add(flameLight);

  // -- the rack barbell, animated: a bar with 20 kg plates matching the model's D02/D03 (centre
  //    3.63,0.68, y 1.12, axis along x). Shown only while bench-pressing; the model's own
  //    barbell meshes are hidden meanwhile, so he really takes it off the supports and puts it back.
  const barbell = new THREE.Group();
  const loadPlates: THREE.Mesh[] = [];
  const steel = new THREE.MeshStandardMaterial({ color: 0x8f979e, metalness: 0.85, roughness: 0.35 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.6 });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.86, 12), steel);
  bar.rotation.z = Math.PI / 2;
  barbell.add(bar);
  for (const side of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 12), steel);
    sleeve.rotation.z = Math.PI / 2; sleeve.position.x = side * 0.78;
    barbell.add(sleeve);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.07, 28), plateMat);
    plate.rotation.z = Math.PI / 2; plate.position.x = side * 0.72;
    barbell.add(plate);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0xb02020, roughness: 0.5 }));
    rim.rotation.y = Math.PI / 2; rim.position.x = side * 0.76;
    barbell.add(rim);
    // extra plates appear as the selected bench load rises: 60 kg base (bar + 2x20),
    // then one smaller plate per side for 80 and another for 100; 40 hides the 20s' rims
    for (const [k, r] of [[0, 0.19], [1, 0.155]] as const) {
      const extra = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.055, 28), plateMat);
      extra.rotation.z = Math.PI / 2; extra.position.x = side * (0.80 + k * 0.06);
      extra.name = `loadPlate${k}`; extra.visible = false;
      loadPlates.push(extra); barbell.add(extra);
    }
  }
  barbell.position.copy(local(BENCH.rack[0], BENCH.rackY, BENCH.rack[1]));
  barbell.rotation.y = BENCH.barYaw;   // along the racked bar's real diagonal axis (D02)
  barbell.visible = false;
  group.add(barbell);

  return { group, tvCanvas, flames, flameLight, mirrorLed, barbell, loadPlates };
}

/** procedural ambient audio: a low room hum with soft gym clanks and a TV murmur, all WebAudio
 *  (no external media). Starts on the enter gesture (autoplay-safe), toggled at the TV spot. */
class RoomAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private clankTimer = 0;
  on = true;
  start(): void {
    if (this.ctx) { void this.ctx.resume(); this.apply(); return; }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(audioOut(ctx, 'ambience'));
      // room tone: filtered noise, very low
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3; }
      const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
      const ng = ctx.createGain(); ng.gain.value = 0.5;
      noise.connect(lp).connect(ng).connect(this.master); noise.start();
      // TV murmur: a wandering band-passed noise, like voices through a wall
      const tv = ctx.createBufferSource(); tv.buffer = buf; tv.loop = true; tv.playbackRate.value = 1.7;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2.5;
      const tg = ctx.createGain(); tg.gain.value = 0.06;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23;
      const lfoG = ctx.createGain(); lfoG.gain.value = 260;
      lfo.connect(lfoG).connect(bp.frequency); lfo.start();
      tv.connect(bp).connect(tg).connect(this.master); tv.start();
      this.apply();
    } catch { /* no audio in this browser: the room stays silent */ }
  }
  private apply(): void {
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.on ? 0.16 : 0, this.ctx.currentTime, 0.4);
    }
  }
  toggle(): boolean { this.on = !this.on; this.start(); this.apply(); return this.on; }
  stop(): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }
  /** an occasional soft plate clank while inside */
  tick(dt: number, inside: boolean): void {
    if (!inside || !this.ctx || !this.master || !this.on) return;
    this.clankTimer -= dt;
    if (this.clankTimer > 0) return;
    this.clankTimer = 7 + Math.random() * 14;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [1240, 1870, 2630]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (0.94 + Math.random() * 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.55);
    }
  }
}

export class CapreraInterior {
  inside = false;
  private prompt: HTMLDivElement;
  private hud: HTMLDivElement;
  private hudStats: HTMLDivElement;
  private hudSig = '';
  private promptSig = '';
  private selectedId: string | null = null;   // chosen prompt when several overlap (sbarra/cyclette)
  private lights: THREE.PointLight[] = [];
  private busy = false;
  private fx = buildEffects();
  private audio = new RoomAudio();
  private active: CapreraSpot | null = null;   // sofa/rack/bike in use
  private rackT = 0;          // seconds since lying on the bench (grip -> unrack -> ready)
  private repT: number | null = null;   // seconds into the one bench repetition the shoot button asked for
  private rerackFrom: { x: number; y: number; z: number } = capreraBenchAt(BENCH.out);   // bar pose when exit asked to rerack
  private sofaFirst = false;  // seated view: false = see him on the sofa, true = his eyes towards the TV
  private pullT: number | null = null;   // seconds into the one pull-up the shoot button asked for
  private pullReps = 0;
  private benchLoad = 60; private benchReps = 0; private benchTarget: number = EXERCISE.rack.target;
  private pullLoad = 0; private pullTarget: number = EXERCISE.pullup.target;
  private bikeLoad = 5; private bikeRevs = 0; private bikeTarget: number = EXERCISE.bike.target;
  private bikeRpm = 0;        // spin-bike cadence: shoot presses push it up, it coasts down
  private bikeAngle = 0;      // flywheel/crank angle, kept in step with the legs
  private bikeParts: { o: THREE.Object3D; m: THREE.Matrix4; cx: number; cy: number }[] = [];
  private rerackT = -1;       // >= 0 while putting the barbell back
  private hiddenBar: THREE.Object3D[] = [];   // the model's own barbell meshes, hidden while he holds it
  private burnersOn = false;
  private lastT = performance.now() / 1000;
  private tvT = 0;

  constructor(private d: { player: Player; models: Models; scene: THREE.Scene; touch: boolean;
    terrain: { colliders: Colliders; decks: Decks;
      setRoom?: (key: string, floors: { ring: [number, number][]; y: number }[] | null) => void };
    character?: { indoor: boolean; indoorCeilingY: number; firstPersonAuto?: boolean; heading?: number;
      activityCam?: CapreraCam; activityHeading?: number;
      animator?: { setEmote(id: number | null, seq?: number, at?: number): void; emoteSpeed?: number;
      hands: CarHands | null; grip: { l: number; r: number } } };
    /** what stays outside: hidden while inside. The house stands on a slope (the ground rises up to 0.9 m
     *  above the room's floor to the west) and the room is larger than its footprint, so terrain, paving,
     *  neighbouring buildings and street objects would come through the floor and the walls */
    outside?: () => THREE.Object3D[] }) {
    this.prompt = document.createElement('div');
    this.prompt.id = 'interior-prompt';
    this.prompt.hidden = true;
    // a press on the prompt is an interact press, never the shoot button: the global mousedown
    // that drives repetitions must not see it first (Danilo: exit started a rep instead)
    for (const ev of ['pointerdown', 'mousedown', 'touchstart'] as const)
      this.prompt.addEventListener(ev, (e) => e.stopPropagation());
    document.body.appendChild(this.prompt);
    // compact exercise HUD (Danilo: no long banner while training): small buttons on the
    // right for execute/exit, load +/- and target +/-, with load and reps/target on top
    this.hud = document.createElement('div');
    this.hud.id = 'exercise-hud'; this.hud.hidden = true;
    this.hudStats = document.createElement('div');
    this.hudStats.className = 'stats';
    const mk = (label: string, title: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.textContent = label; b.title = title; b.className = cls;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const row = (...els: HTMLElement[]) => {
      const r = document.createElement('div'); r.className = 'row'; r.append(...els); return r;
    };
    this.hud.append(this.hudStats,
      row(mk('−', 'Carico −', () => this.adjustLoad(-1)), mk('+', 'Carico +', () => this.adjustLoad(1))),
      row(mk('◎', 'Esegui ripetizione / pedala', () => { this.action(); }, 'go'),
        mk('✕', 'Esci dall\'esercizio', () => { void this.interact(); }, 'exit')),
      row(mk('−', 'Ripetizioni obiettivo −', () => this.adjustTarget(-1)),
        mk('+', 'Ripetizioni obiettivo +', () => this.adjustTarget(1))));
    for (const ev of ['pointerdown', 'mousedown', 'touchstart'] as const)
      this.hud.addEventListener(ev, (e) => e.stopPropagation());
    document.body.appendChild(this.hud);
    d.scene.add(this.fx.group);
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
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyQ' && this.inside && !this.active && capreraSpots(this.d.player.pos).length > 1) {
        e.stopImmediatePropagation();
        this.cycleChoice();
        return;
      }
      if (this.inside && this.active && ['Equal', 'NumpadAdd'].includes(e.code)) { e.stopImmediatePropagation(); this.adjustLoad(1); return; }
      if (this.inside && this.active && ['Minus', 'NumpadSubtract'].includes(e.code)) { e.stopImmediatePropagation(); this.adjustLoad(-1); return; }
      if (e.code !== 'KeyF') return;
      if (capreraNear(this.d.player.pos, this.inside) || (this.inside && (this.active || capreraSpot(this.d.player.pos)))) {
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

  /** per frame: prompts (door, interactables), first-person zones, TV picture, flames, audio */
  update(): void {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - this.lastT);
    this.lastT = now;
    const pos = this.d.player.pos;
    // automatic first person in the tight stanzino/bathroom; indoor third person elsewhere inside
    if (this.d.character) {
      this.d.character.firstPersonAuto = this.inside && ((capreraZone(pos) !== 'room' && !this.active)
        || (this.active?.id === 'sofa' && this.sofaFirst));
      this.d.character.activityCam = !this.inside ? null
        : this.active?.id === 'rack' ? 'bench'
        : this.active?.id === 'pullup' ? 'pullup'
        : this.active?.id === 'bike' ? 'bike'
        : this.active?.id === 'sofa' ? (this.sofaFirst ? 'sofaFirst' : 'sofa') : null;
      if (this.active?.use) this.d.character.activityHeading = this.active.use.heading;
    }
    this.audio.tick(dt, this.inside);
    if (this.inside) {
      // TV picture: a little animated scene (sea, sun, a boat) redrawn ~8 times a second
      this.tvT += dt;
      if (this.tvT > 0.12) {
        this.tvT = 0;
        const g = this.fx.tvCanvas.getContext('2d')!;
        const t = now;
        const sky = g.createLinearGradient(0, 0, 0, 144);
        sky.addColorStop(0, '#7ec8e8'); sky.addColorStop(0.62, '#cfeef7'); sky.addColorStop(0.63, '#1d6f9e');
        sky.addColorStop(1, '#14506f');
        g.fillStyle = sky; g.fillRect(0, 0, 256, 144);
        g.fillStyle = '#fff3b0';
        g.beginPath(); g.arc(205 + Math.sin(t * 0.1) * 8, 34, 15, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          g.beginPath();
          for (let x = 0; x <= 256; x += 8) {
            const y = 98 + i * 9 + Math.sin(x * 0.06 + t * 2.2 + i) * 2.4;
            if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
        }
        const bx = 128 + Math.sin(t * 0.35) * 62, by = 92 + Math.sin(t * 2.2) * 2;
        g.fillStyle = '#8a4b2a'; g.beginPath();
        g.moveTo(bx - 20, by); g.lineTo(bx + 20, by); g.lineTo(bx + 12, by + 9); g.lineTo(bx - 12, by + 9);
        g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath();
        g.moveTo(bx, by - 2); g.lineTo(bx, by - 30); g.lineTo(bx + 16, by - 2); g.closePath(); g.fill();
        g.fillStyle = 'rgba(10,25,40,.75)'; g.fillRect(0, 126, 256, 18);
        g.fillStyle = '#fff'; g.font = '600 11px system-ui';
        g.fillText('San Pietro TV · il mare di Carloforte', 10, 139);
        const tex = (this.fx.group.children.find((c) => c instanceof THREE.Mesh
          && (c.material as THREE.MeshBasicMaterial).map?.image === this.fx.tvCanvas) as THREE.Mesh | undefined)
          ?.material as THREE.MeshBasicMaterial | undefined;
        if (tex?.map) tex.map.needsUpdate = true;
      }
      // burner flames flicker
      if (this.burnersOn) {
        this.fx.flames.forEach((f, i) => {
          f.visible = true;
          const s = 0.85 + Math.sin(now * 17 + i * 1.7) * 0.18;
          f.scale.set(1, s, 1);
        });
        this.fx.flameLight.intensity = 2.4 + Math.sin(now * 13) * 0.5;
      }
    }
    // bench press: lie supine, grip the racked bar, unrack over the chest, one rep per shoot
    // press; F again reracks it (from ready or mid-rep) before he stands (stopSpot restores it)
    if (this.active?.id === 'rack') {
      const anim = this.d.character?.animator;
      const setBar = (bar: { x: number; y: number; z: number }) => {
        this.fx.barbell.position.copy(local(bar.x, bar.y, bar.z));
        if (anim) {   // hands closed on the bar itself, moving with it (Danilo: contact)
          const h = capreraBenchHands(bar);
          const [bx, bz] = BENCH.barAxis, [ax, az] = BENCH.axis;
          const target = (at: [number, number, number], side: number) => ({
            wrist: local(...at),
            bar: { at: local(...at), palm: new THREE.Vector3(0, 1, 0),
              thumb: new THREE.Vector3(-side * bx, 0, -side * bz), radius: 0.02 },
            // elbows descend downwards towards the ribs (Danilo), a touch out along the bar
            pole: new THREE.Vector3(side * bx * 0.3 + ax * 0.15, -1, side * bz * 0.3 + az * 0.15),
          });
          anim.hands = { left: target(h.left, 1), right: target(h.right, -1), wl: 1, wr: 1 };
          anim.grip = { l: 1, r: 1 };
        }
      };
      if (this.rerackT >= 0) {
        this.rerackT += dt;
        setBar(capreraBenchRerackAt(this.rerackT / BENCH.rerack, this.rerackFrom));
        if (this.rerackT >= BENCH.rerack) { this.rerackT = -1; this.stopSpot(); }
      } else {
        this.rackT += dt;
        if (this.repT !== null) {
          this.repT += dt;
          if (this.repT >= BENCH.cycle) {   // one repetition done: hold it over the chest again
            this.repT = null; this.benchReps++;
            anim?.setEmote(12, Math.floor(Math.random() * 1_000_000), 0.79);
          }
        }
        setBar(capreraBenchAt(this.rackT, this.repT));
      }
    }
    // pull-ups: hang under the wall bar; one repetition per shoot press, then hang again
    if (this.active?.id === 'pullup') {
      if (this.pullT !== null) {
        this.pullT += dt;
        if (this.pullT >= PULLUP.cycle) {
          this.pullT = null; this.pullReps++;
          this.d.character?.animator?.setEmote(9, Math.floor(Math.random() * 1_000_000), 0.44);
        }
      }
      const pose = capreraPullupAt(this.pullT);
      const [ux, uz] = this.active.use!.at;
      this.d.player.pos.set(CAPRERA.origin[0] + ux, CAPRERA.floorY + 1.7 + pose.lift,
        CAPRERA.origin[1] + uz);
      // hands on the bar (Danilo): two-bone IK wrists + closed fingers round it, all the rep
      const anim = this.d.character?.animator;
      if (anim) {
        const h = capreraPullupHands();
        const target = (at: [number, number, number], thumbX: number) => ({
          wrist: local(...at),
          bar: { at: local(...at), palm: new THREE.Vector3(0, 0, 1),
            thumb: new THREE.Vector3(thumbX, 0, 0), radius: 0.02 },
          // elbows point down and back towards the ribs as the arms bend (Danilo), not
          // flaring forward/out: the IK pole hangs below-behind each shoulder
          pole: new THREE.Vector3(0, -1, -0.45),
        });
        anim.hands = { left: target(h.left, -1), right: target(h.right, 1), wl: 1, wr: 1 };
        anim.grip = { l: 1, r: 1 };
      }
    }
    // spin-bike workout: cadence coasts down, legs/flywheel/cranks turn together at that cadence
    if (this.active?.id === 'bike') {
      const anim = this.d.character?.animator;
      if (anim) {   // hands closed on the handlebar grips (Danilo: contact, not hovering)
        const h = capreraBikeHands();
        const target = (at: [number, number, number], side: number) => ({
          wrist: local(...at),
          bar: { at: local(...at), palm: new THREE.Vector3(0, -1, 0),
            thumb: new THREE.Vector3(0, 0, -side), radius: 0.02 },
          pole: new THREE.Vector3(0.45, -1, side * 0.2),   // elbows down and back
        });
        anim.hands = { left: target(h.left, 1), right: target(h.right, -1), wl: 1, wr: 1 };
        anim.grip = { l: 1, r: 1 };
      }
      this.bikeRpm = capreraBikeCadence(this.bikeRpm, dt);
      if (this.d.character?.animator) this.d.character.animator.emoteSpeed = capreraPedalRate(this.bikeRpm);
      this.bikeAngle -= (this.bikeRpm / 60) * Math.PI * 2 * dt;
      this.bikeRevs += (this.bikeRpm / 60) * dt;
      const rot = new THREE.Matrix4(), tmp = new THREE.Matrix4();
      for (const part of this.bikeParts) {
        rot.makeRotationZ(this.bikeAngle);
        tmp.makeTranslation(part.cx, part.cy, 0).multiply(rot)
          .multiply(new THREE.Matrix4().makeTranslation(-part.cx, -part.cy, 0)).multiply(part.m);
        tmp.decompose(part.o.position, part.o.quaternion, part.o.scale);
      }
    }
    // prompt: an active activity first, then every interactable in reach (sbarra and cyclette
    // overlap: both stay visible and selectable, Danilo), then the door
    const key = this.d.touch ? '🚪' : '<kbd>F</kbd>';
    const render = (items: { id: string; html: string; selected: boolean }[]) => {
      // rebuild only when the choices/selection change; a changing label (bike rpm) updates
      // the existing button in place, so a tap on the exit prompt is never lost to a DOM
      // replacement between pointerdown and click (Danilo: exit must always work)
      const sig = items.map((i) => `${i.id}:${i.selected ? 1 : 0}`).join('|');
      this.prompt.hidden = !items.length;
      if (sig === this.promptSig) {
        items.forEach((i, k) => {
          const b = this.prompt.children[k] as HTMLButtonElement | undefined;
          if (b && b.innerHTML !== i.html) b.innerHTML = i.html;
        });
        return;
      }
      this.promptSig = sig;
      this.prompt.replaceChildren(...items.map((i) => {
        const b = document.createElement('button');
        b.innerHTML = i.html;
        b.className = i.selected ? 'selected' : '';
        b.addEventListener('click', () => void this.interact(i.id === 'door' ? undefined : i.id));
        return b;
      }));
    };
    if (this.inside && this.active?.activeLabel) {
      render([]);   // no long banner while training (Danilo): compact right-side HUD instead
      this.renderHud();
      return;
    }
    this.hud.hidden = true; this.hudSig = '';
    const spots = this.inside ? capreraSpots(pos) : [];
    if (spots.length) {
      if (!spots.some((sp) => sp.id === this.selectedId)) this.selectedId = spots[0].id;
      const hint = spots.length > 1 && !this.d.touch ? ' · <kbd>Q</kbd>/D-pad: scegli' : '';
      render(spots.map((sp) => ({
        id: sp.id, selected: sp.id === this.selectedId,
        html: `${sp.id === this.selectedId ? key : '·'} ${sp.id === 'burners' && this.burnersOn ? sp.activeLabel! : sp.id === 'tv' ? `Audio TV / palestra: ${this.audio.on ? 'spegni' : 'accendi'}` : sp.label}${sp.id === this.selectedId ? hint : ''}`,
      })));
      return;
    }
    this.selectedId = null;
    const near = capreraNear(pos, this.inside);
    render(near ? [{ id: 'door', selected: true,
      html: this.inside ? `${key} Esci in Via Caprera` : `${key} Entra in Via Caprera 51a` }] : []);
  }

  private exerciseState(): { id: CapreraExerciseId; load: number; reps: number; target: number } | null {
    if (this.active?.id === 'rack') return { id: 'rack', load: this.benchLoad, reps: this.benchReps, target: this.benchTarget };
    if (this.active?.id === 'pullup') return { id: 'pullup', load: this.pullLoad, reps: this.pullReps, target: this.pullTarget };
    if (this.active?.id === 'bike') return { id: 'bike', load: this.bikeLoad, reps: this.bikeRevs, target: this.bikeTarget };
    return null;
  }
  private adjustLoad(delta: number): void {
    const st = this.exerciseState(); if (!st) return;
    const load = capreraAdjustLoad(st.id, st.load, delta);
    if (st.id === 'rack') { this.benchLoad = load; this.applyBenchLoad(); }
    if (st.id === 'pullup') this.pullLoad = load;
    if (st.id === 'bike') this.bikeLoad = load;
    this.hudSig = '';
  }
  private adjustTarget(delta: number): void {
    const st = this.exerciseState(); if (!st) return;
    const step = st.id === 'bike' ? 10 : 1;
    const next = Math.min(st.id === 'bike' ? 200 : 30, Math.max(step, st.target + delta * step));
    if (st.id === 'rack') this.benchTarget = next;
    if (st.id === 'pullup') this.pullTarget = next;
    if (st.id === 'bike') this.bikeTarget = next;
    this.hudSig = '';
  }
  private applyBenchLoad(): void {
    const extras = this.benchLoad >= 100 ? 2 : this.benchLoad >= 80 ? 1 : 0;
    for (const plate of this.fx.loadPlates)
      plate.visible = Number(plate.name.slice(-1)) < extras;
  }
  private renderHud(): void {
    const st = this.exerciseState();
    this.hud.hidden = false;
    const html = st ? (() => { const s = capreraExerciseStats(st.id, st.load, st.reps, st.target, this.bikeRpm);
      return `<b>${s.load}</b><span>${s.reps}</span>`; })()
      : '<b>Divano</b><span>◎ vista · ✕ alzati</span>';
    if (html !== this.hudSig) { this.hudSig = html; this.hudStats.innerHTML = html; }
    // load/target rows only make sense for the exercises, not the sofa
    for (const row of [this.hud.children[1], this.hud.children[3]] as HTMLElement[])
      row.style.display = st ? '' : 'none';
  }

  /** start/stop using the sofa, rack or bike: pose + seated lock, F again to get up cleanly */
  private useSpot(spot: CapreraSpot): void {
    const player = this.d.player;
    if (this.active === spot) { this.stopSpot(); return; }
    if (!spot.use) return;
    this.active = spot;
    const [ux, uz] = spot.use.at;
    player.place(CAPRERA.origin[0] + ux, CAPRERA.origin[1] + uz, spot.use.heading,
      CAPRERA.floorY + 1.7 + (spot.use.lift ?? 0));
    player.seated = true;   // no walking/gravity while using it; camera still looks
    if (this.d.character) this.d.character.heading = spot.use.heading;
    if (spot.id === 'rack') {
      // bench press: hide the model's bar/plates, show the animated one on the supports, lie
      // supine centred on the bench gripping it (emote_bench_hold); update() unracks over the
      // chest and the shoot button presses one repetition at a time. Camera orbits freely
      this.rackT = 0; this.repT = null; this.rerackT = -1; this.benchReps = 0; this.applyBenchLoad();
      this.d.player.yaw = spot.use.heading + Math.PI / 2 + 0.5; this.d.player.pitch = -0.16;   // foot-west diagonal (see capreraCamPose)
      this.hiddenBar = [];
      this.d.models.group.traverse((o) => {
        if (/^D0[23]_/.test(o.name) && o.visible) { o.visible = false; this.hiddenBar.push(o); }
      });
      this.fx.barbell.visible = true;
      this.fx.barbell.position.copy(local(BENCH.rack[0], BENCH.rackY, BENCH.rack[1]));
      this.d.character?.animator?.setEmote(12, Math.floor(Math.random() * 1_000_000));
      return;
    }
    if (spot.id === 'pullup') {   // hang from the wall bar, still, until the shoot button asks a rep
      this.pullT = null; this.pullReps = 0;
      this.d.player.yaw = ACTIVITY_VIEW.pullup.yaw; this.d.player.pitch = ACTIVITY_VIEW.pullup.pitch;
      this.d.character?.animator?.setEmote(9, Math.floor(Math.random() * 1_000_000));
      return;
    }
    if (spot.id === 'bike') {
      // climb on and start from a standstill: presses build the cadence, it coasts when he stops.
      // The model's flywheel/cranks/pedals turn with the legs (their baked matrices, spun about
      // the crank centre 1.54,0.45 / flywheel centre 1.21,0.45 in the model's own coordinates)
      this.bikeRpm = 0; this.bikeAngle = 0; this.bikeRevs = 0; this.bikeParts = [];
      this.d.player.yaw = ACTIVITY_VIEW.bike.yaw; this.d.player.pitch = ACTIVITY_VIEW.bike.pitch;
      this.d.models.group.traverse((o) => {
        if (/^C03_(volano|pedivella|pedale)/.test(o.name)) {
          o.updateMatrix();
          const flywheel = o.name.startsWith('C03_volano');
          this.bikeParts.push({ o, m: o.matrix.clone(), cx: flywheel ? 1.21 : 1.54, cy: 0.45 });
        }
      });
      if (this.d.character?.animator) this.d.character.animator.emoteSpeed = 0;
      this.d.character?.animator?.setEmote(6, Math.floor(Math.random() * 1_000_000));
      return;
    }
    if (spot.id === 'sofa') {   // see him seated first (camera in front, looking back at him);
      this.sofaFirst = false;   // mouse/touch/pad then orbit freely round him (Danilo)
      this.d.player.yaw = spot.use.heading + Math.PI; this.d.player.pitch = -0.04;
    }
    const emote = spot.id === 'sofa' ? 3 : 6;   // sit / pedal (anims.ts)
    this.d.character?.animator?.setEmote(emote, Math.floor(Math.random() * 1_000_000));
  }
  private stopSpot(): void {
    const spot = this.active;
    this.active = null;
    this.repT = null; this.sofaFirst = false; this.pullT = null;
    if (spot?.id === 'bike') {   // flywheel/cranks back where the model has them, legs stop
      for (const part of this.bikeParts) part.m.decompose(part.o.position, part.o.quaternion, part.o.scale);
      this.bikeParts = []; this.bikeRpm = 0;
      if (this.d.character?.animator) this.d.character.animator.emoteSpeed = 1;
    }
    if (this.d.character) { this.d.character.activityCam = null; this.d.character.firstPersonAuto = false; }
    this.rerackT = -1;
    if (spot?.id === 'rack') {   // the bar is back on its supports: the model's own barbell returns
      this.fx.barbell.visible = false;
      for (const o of this.hiddenBar) o.visible = true;
      this.hiddenBar = [];
    }
    this.d.character?.animator?.setEmote(null);
    if (this.d.character?.animator) { this.d.character.animator.hands = null; this.d.character.animator.grip = { l: 0, r: 0 }; }
    this.d.player.seated = false;
    if (spot?.use) {
      const [ex, ez] = spot.use.exit;
      this.d.player.place(CAPRERA.origin[0] + ex, CAPRERA.origin[1] + ez,
        spot.use.exitHeading ?? spot.use.heading, CAPRERA.floorY + 1.7);
    }
  }

  /** the shoot button (left click / ◎ / pad R2) while using the rack or the sofa: one bench
   *  repetition, or toggle the seated view. True when taken, so the pistol never fires in here. */
  action(): boolean {
    if (!this.inside || !this.active) return false;
    if (this.active.id === 'rack') {
      if (this.rerackT < 0 && this.rackT >= BENCH.out && this.repT === null) {
        if (this.benchReps >= this.benchTarget) this.benchReps = 0;   // set complete: start a new one
        this.repT = 0;
        this.d.character?.animator?.setEmote(11, Math.floor(Math.random() * 1_000_000));
      }
      return true;
    }
    if (this.active.id === 'pullup') {
      if (this.pullT === null) {
        if (this.pullReps >= this.pullTarget) this.pullReps = 0;
        this.pullT = 0;
        this.d.character?.animator?.setEmote(10, Math.floor(Math.random() * 1_000_000));
      }
      return true;
    }
    if (this.active.id === 'bike') {
      this.bikeRpm = capreraBikeCadence(this.bikeRpm, 0, 0.7 + this.bikeLoad * 0.06);   // press: pedal harder, resistance level counts
      return true;
    }
    if (this.active.id === 'sofa') {
      this.sofaFirst = !this.sofaFirst;
      if (this.active.use) {   // first person starts facing the TV, third in front of him;
        this.d.player.yaw = this.active.use.heading + (this.sofaFirst ? 0 : Math.PI);
        this.d.player.pitch = -0.04;   // then the look/orbit is free (Danilo)
      }
      return true;
    }
    return false;
  }
  /** an activity the shoot button drives (main.ts shows ◎ and keeps the pistol away meanwhile) */
  get actionActive(): boolean {
    return this.inside && (this.active?.id === 'rack' || this.active?.id === 'sofa'
      || this.active?.id === 'pullup' || this.active?.id === 'bike');
  }

  /** F / X / touch button: enter/leave by the doors, or use the nearest interactable inside.
   *  True when the interior took it (main's pad handling falls through otherwise). */
  /** Q / D-pad sideways: move the selection between overlapping prompts (sbarra/cyclette) */
  cycleChoice(): boolean {
    if (!this.inside || this.active) return false;
    const spots = capreraSpots(this.d.player.pos);
    if (spots.length < 2) return false;
    this.selectedId = capreraCycleSpot(spots, this.selectedId)?.id ?? null;
    this.promptSig = '';   // redraw the selection at once
    return true;
  }

  async interact(choiceId?: string): Promise<boolean> {
    if (this.busy) return false;
    if (this.inside && this.active) {
      // exit always works (Danilo): mid-repetition, mid-pedal, hanging — never discarded
      const exit = capreraExitAction(this.active.id, this.rackT, this.rerackT);
      if (exit === 'wait') return true;   // already reracking: let that finish
      if (exit === 'rerack') {
        // the repetition stops where it is; the bar goes back on the supports from there,
        // then he stands (the exit press itself never starts a repetition, Danilo)
        this.rerackFrom = capreraBenchAt(this.rackT, this.repT);
        this.repT = null;
        this.rerackT = 0;
        this.d.character?.animator?.setEmote(12, Math.floor(Math.random() * 1_000_000), 0.79);
        return true;
      }
      this.stopSpot(); return true;
    }
    if (this.inside) {
      const spots = capreraSpots(this.d.player.pos);
      const spot = spots.find((sp) => sp.id === (choiceId ?? this.selectedId)) ?? spots[0] ?? null;
      if (spot) {
        if (spot.id === 'burners') {
          this.burnersOn = !this.burnersOn;
          if (!this.burnersOn) {
            for (const f of this.fx.flames) f.visible = false;
            this.fx.flameLight.intensity = 0;
          }
        } else if (spot.id === 'tv') {
          this.audio.toggle();
        } else {
          this.useSpot(spot);
        }
        return true;
      }
    }
    if (!capreraNear(this.d.player.pos, this.inside)) return false;
    this.busy = true;
    try {
      if (this.inside) {
        const d = capreraDoorFront();
        this.inside = false;
        this.stopSpot();
        this.burnersOn = false;
        for (const f of this.fx.flames) f.visible = false;
        this.fx.flameLight.intensity = 0;
        this.fx.group.visible = false;
        this.audio.stop();
        if (this.d.character) {
          this.d.character.indoor = false;   // normal outdoor camera again
          this.d.character.firstPersonAuto = false;
        }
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
        this.fx.group.visible = true;
        this.audio.start();   // the enter press is the user gesture autoplay policies want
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

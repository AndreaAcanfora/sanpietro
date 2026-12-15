import { describe, expect, it } from 'vitest';
import { controlsMode } from './keyhint';
import { canExitHeli, heliBodyQuat, cleanHeli, DAM_PAVED_WIDTH, HELI_CYCLIC, HELI_DESKTOP_KEYS, HELI_EYE, HELI_SEATS, HELIPAD, HeliGuns, heliExitSpot, heliSeatRoot, heliStart, heliToWorld, makeCockpit, makeHelicopter, makeHelipad, stepHeli } from './helicopter';

describe('helicopter on the dam', () => {
  it('desktop gets key hints, never the mobile buttons; touch keeps its buttons', () => {
    expect(controlsMode(false)).toBe('keys');
    expect(controlsMode(true)).toBe('touch');
    for (const key of ['W', 'S', 'A', 'D', 'Spazio', 'C', 'Shift', 'V', 'F'])
      expect(HELI_DESKTOP_KEYS).toContain(`<kbd>${key}</kbd>`);
  });

  it('starts landed on the H pad and lifts only with the rotor up', () => {
    let s = heliStart();
    expect(s.landed).toBe(true);
    expect(Math.hypot(s.x - HELIPAD.x, s.z - HELIPAD.z)).toBe(0);
    s = stepHeli(s, { pitch: 0, yaw: 0, lift: 1 }, 0.1, HELIPAD.y, true);
    expect(s.y).toBeCloseTo(HELIPAD.y + 0.55, 5);            // rotor still spooling
    for (let i = 0; i < 60; i++) s = stepHeli(s, { pitch: 0, yaw: 0, lift: 1 }, 0.1, HELIPAD.y, true);
    expect(s.y).toBeGreaterThan(HELIPAD.y + 4);
    expect(s.landed).toBe(false);
  });

  it('flies forward with W pitch, yaws with A/D, and lands back on the pad', () => {
    let s = { ...heliStart(), rotor: 1, y: HELIPAD.y + 20, landed: false };
    const z0 = s.z;
    for (let i = 0; i < 30; i++) s = stepHeli(s, { pitch: 1, yaw: 0, lift: 0 }, 0.1, HELIPAD.y, true);
    expect(Math.hypot(s.vx, s.vz)).toBeGreaterThan(8);
    expect(s.z).not.toBeCloseTo(z0, 0);
    expect(s.pitch).toBeLessThan(0); // W forward: nose down
    const yaw0 = s.yaw;
    for (let i = 0; i < 10; i++) s = stepHeli(s, { pitch: 0, yaw: 1, lift: 0 }, 0.1, HELIPAD.y, true);
    expect(s.yaw).toBeGreaterThan(yaw0 + 0.8);
    const back = stepHeli({ ...heliStart(), rotor: 1, y: HELIPAD.y + 20, landed: false }, { pitch: -1, yaw: 0, lift: 0 }, 0.5, HELIPAD.y, true);
    expect(back.pitch).toBeGreaterThan(0); // S back: nose up
    expect(cleanHeli({x:1,y:2,z:3,yaw:0,pitch:-0.2,roll:0,rotor:1,landed:false,pilot:'a'})?.x).toBe(1);
    expect(cleanHeli({x:'no'})).toBeUndefined();
    s = { ...heliStart(), rotor: 1, y: HELIPAD.y + 3, landed: false };
    for (let i = 0; i < 80 && !s.landed; i++) s = stepHeli(s, { pitch: 0, yaw: 0, lift: -1 }, 0.1, HELIPAD.y, true);
    expect(s.landed).toBe(true);
    expect(s.y).toBeCloseTo(HELIPAD.y + 0.55, 5);
  });

  it('twin guns fire, heat up, lock out and cool down', () => {
    const guns = new HeliGuns();
    expect(guns.update(0.1, false)).toBe(0);
    expect(guns.update(0.1, true)).toBeGreaterThan(0);
    for (let i = 0; i < 80; i++) guns.update(0.1, true);
    expect(guns.canFire).toBe(false);                        // overheated
    for (let i = 0; i < 40; i++) guns.update(0.1, false);
    expect(guns.canFire).toBe(true);
    expect(guns.ammo).toBeLessThan(900);
  });

  it('cockpit has dashboard, glass and pillars for first person', () => {
    const names: string[] = []; makeCockpit().traverse((o) => names.push(o.name));
    expect(names).toContain('dashboard'); expect(names).toContain('windshield-glass');
    expect(names).toContain('side-glass'); expect(names).toContain('pillar'); expect(names).toContain('cyclic');
    expect(names).toContain('compass'); expect(names).toContain('centre-pillar');
    expect(names.filter((n) => n === 'gauge')).toHaveLength(6);
    expect(names.filter((n) => n === 'seat')).toHaveLength(4);
    expect(names.filter((n) => n === 'pedal')).toHaveLength(4);
  });

  it('occupants sit on their seat and turn with the helicopter, eye at the pilot head', () => {
    const hips: [number, number, number] = [0, 0.95, 0.03];
    // the body root is a hips-height below the seat's hip point, not on it (head in the roof before)
    const root = heliSeatRoot(0, hips);
    expect(root[1]).toBeCloseTo(HELI_SEATS[0][1] - 0.95, 5);
    expect(root[1]).toBeLessThan(0.3);
    // the eye is just above and ahead of the pilot's hips, the cyclic between his legs ahead of them
    expect(HELI_EYE[0]).toBe(HELI_SEATS[0][0]);
    expect(HELI_EYE[1] - HELI_SEATS[0][1]).toBeGreaterThan(0.45);
    expect(HELI_EYE[1] - HELI_SEATS[0][1]).toBeLessThan(0.65);
    expect(HELI_CYCLIC[2]).toBeLessThan(HELI_SEATS[0][2]);
    expect(HELI_CYCLIC[1]).toBeLessThan(HELI_SEATS[0][1]);
    // in a right turn (yaw down, banked) every seat stays at the same place in the heli frame:
    // world places move, the local seat does not drift out of the door
    const straight = { x: 100, y: 30, z: 200, yaw: 0, pitch: 0, roll: 0 };
    const right = { ...straight, yaw: -1.15, pitch: -0.08, roll: 0.3 };
    for (let seat = 0; seat < 4; seat++) {
      const a = heliToWorld(straight, HELI_SEATS[seat]);
      const b = heliToWorld(right, HELI_SEATS[seat]);
      expect(a.distanceTo(b)).toBeGreaterThan(0.2);              // it really moved with the turn
      const back = heliToWorld({ ...right, yaw: 0, pitch: 0, roll: 0 }, HELI_SEATS[seat]);
      expect(back.distanceTo(a)).toBeCloseTo(0, 5);
    }
    // turning right (nose from north towards east) swings the pilot seat east with the nose
    const p = heliToWorld(right, HELI_SEATS[0]);
    expect(p.x).toBeGreaterThan(straight.x);
  });
  it('a seated body banks and pitches WITH the cabin, never against it', async () => {
    const THREE = await import('three');
    // right bank (roll +), left bank, nose down/up, combined: the body's up is the cabin's up
    // and its facing (+z model) is the nose (-z of the helicopter frame)
    for (const att of [
      { yaw: -0.72, pitch: 0, roll: 0.28 }, { yaw: -0.72, pitch: 0, roll: -0.28 },
      { yaw: 1.9, pitch: -0.32, roll: 0 }, { yaw: 1.9, pitch: 0.3, roll: -0.25 },
      { yaw: 0, pitch: -0.2, roll: 0.3 },
    ]) {
      const q = heliBodyQuat(att);
      const heli = new THREE.Euler(att.pitch, att.yaw, att.roll, 'YXZ');
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const cabinUp = new THREE.Vector3(0, 1, 0).applyEuler(heli);
      expect(up.distanceTo(cabinUp)).toBeCloseTo(0, 6);
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const nose = new THREE.Vector3(0, 0, -1).applyEuler(heli);
      expect(facing.distanceTo(nose)).toBeCloseTo(0, 6);
      // the head (0.6 m above the hips) stays over the seat, inside the cabin width
      const head = new THREE.Vector3(0, 0.6, 0).applyQuaternion(q);
      const seatHead = new THREE.Vector3(0, 0.6, 0).applyEuler(heli);
      expect(head.distanceTo(seatHead)).toBeCloseTo(0, 6);
    }
  });
  it('getting out: landed or just touching works, in the air it does not', () => {
    const ground = HELIPAD.y;
    expect(canExitHeli(heliStart(), ground)).toBe(true);
    // resting on the surface but the landed flag has not caught up: F must still work
    expect(canExitHeli({ ...heliStart(), landed: false, vy: -1 }, ground)).toBe(true);
    // a metre up, or sliding fast along the ground: land first
    expect(canExitHeli({ ...heliStart(), landed: false, y: ground + 1.55 }, ground)).toBe(false);
    expect(canExitHeli({ ...heliStart(), landed: false, vx: 8 }, ground)).toBe(false);
    expect(canExitHeli({ ...heliStart(), landed: false, y: ground + 30 }, ground)).toBe(false);
    // the exit spot is beside the fuselage (not inside it), eyes 1.7 m over the skid line
    const spot = heliExitSpot(heliStart());
    expect(Math.hypot(spot.x - HELIPAD.x, spot.z - HELIPAD.z)).toBeCloseTo(2.6, 5);
    expect(spot.y - HELIPAD.y).toBeCloseTo(1.7, 5);
  });
  it('model is yellow with cockpit, guns underneath and an H pad', () => {
    const { group, guns, cockpit } = makeHelicopter();
    expect(guns).toHaveLength(2);
    expect(guns[0].getWorldPosition(guns[0].position.clone()).y).toBeLessThan(1);
    expect(cockpit.children.length).toBeGreaterThan(10);
    const colors = new Set<number>();
    group.traverse((o) => { const m = (o as { material?: { color?: { getHex(): number } } }).material; if (m?.color) colors.add(m.color.getHex()); });
    expect(colors.has(0xf5b800)).toBe(true);                 // yellow fuselage
    expect(makeHelipad().children.length).toBeGreaterThan(12);
    // marking stays inside the paved dam arm, lamps included
    expect(HELIPAD.r * 2).toBeLessThan(DAM_PAVED_WIDTH);
    for (const lamp of makeHelipad().children.slice(5)) expect(Math.hypot(lamp.position.x, lamp.position.z)).toBeLessThan(DAM_PAVED_WIDTH / 2 - 0.3);
    // AW109-like rescue detail: wheeled gear (no skids), medical star, 4 blades w/ tips
    const names: string[] = []; group.traverse((o) => names.push(o.name));
    expect(names.filter((n) => n === 'main-wheel')).toHaveLength(2);
    expect(names).toContain('nose-wheel'); expect(names).not.toContain('skid');
    expect(names.filter((n) => n === 'medical-star')).toHaveLength(2);
    expect(names.filter((n) => n === 'rotor-blade')).toHaveLength(4);
    expect(names.filter((n) => n === 'blade-tip')).toHaveLength(4);
    expect(names.filter((n) => n === 'machine-gun')).toHaveLength(2);
    expect(names.length).toBeGreaterThan(110);
  });
});

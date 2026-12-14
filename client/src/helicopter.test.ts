import { describe, expect, it } from 'vitest';
import { cleanHeli, DAM_PAVED_WIDTH, HELIPAD, HeliGuns, heliStart, makeCockpit, makeHelicopter, makeHelipad, stepHeli } from './helicopter';

describe('helicopter on the dam', () => {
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

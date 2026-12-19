import { describe, expect, it } from 'vitest';
import { M2, VOICES, driveRating, objectiveLabel, mission2Done, mission2HidesNavPanel, mission2NextAsk, saveMission2Done, saveMission2NextAsk, voiceOf } from '../src/mission2';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

describe('mission 2 places', () => {
  it('Carabinieri at Via Salvo D’Acquisto 54 in game coords', () => {
    // real 39.149422, 8.306373 -> UTM32 -> local metres
    expect(M2.carabinieri.x).toBeCloseTo(3313.9, 0);
    expect(M2.carabinieri.z).toBeCloseTo(-1087.4, 0);
    expect(M2.pegli.x).toBeGreaterThan(3200);
    expect(M2.sea.x).toBeGreaterThan(3700); // dam / helipad side
  });
});

describe('mission 2 voices', () => {
  it('all four companions have a full script', () => {
    for (const id of ['lisanna', 'valeria', 'elena', 'sara']) {
      const v = VOICES[id];
      expect(v.intro.length).toBe(3);
      expect(v.messages.length).toBe(3);
      expect(v.open.length).toBe(2);
      expect(v.bar.length).toBe(2);
      for (const line of [v.toScooter, v.mounted, v.picked, v.swap, v.thrown, v.fast, v.crash, v.fall, v.wrong])
        expect(line.length).toBeGreaterThan(15);
    }
    expect(voiceOf('unknown').intro).toEqual(VOICES.lisanna.intro);
  });
  it('scripts never name a real person as the culprit', () => {
    const all = JSON.stringify(VOICES);
    expect(all).not.toMatch(/Andrea|Danilo/);
  });
});

describe('mission 2 persistence', () => {
  it('completion and postpone are per profile', () => {
    const s = store();
    expect(mission2Done('Andrea', s)).toBe(false);
    saveMission2Done('Andrea', 'prudente', s);
    expect(mission2Done('andrea', s)).toBe(true);
    expect(mission2Done('Ospite', s)).toBe(false);
    saveMission2NextAsk('Andrea', 123456, s);
    expect(mission2NextAsk('Andrea', s)).toBe(123456);
    expect(mission2NextAsk('Ospite', s)).toBe(0);
  });
});

describe('mission 2 driving rating', () => {
  const base = { fast: 0, crashes: 0, falls: 0, wrong: 0, opened: 0 };
  it('clean driving is prudente, chaos is incubo, opening never counts', () => {
    expect(driveRating(base)).toBe('prudente');
    expect(driveRating({ ...base, opened: 5 })).toBe('prudente');
    expect(driveRating({ ...base, crashes: 1 })).toBe('spericolata');
    expect(driveRating({ ...base, crashes: 2, falls: 1 })).toBe('incubo');
  });
});

describe('mission 2 navigator panel', () => {
  it('hidden only while driving during the mission', () => {
    expect(mission2HidesNavPanel(true, true)).toBe(true);    // mission, at the wheel: card gone
    expect(mission2HidesNavPanel(true, false)).toBe(true);   // mission, on foot: card gone too
    expect(mission2HidesNavPanel(false, true)).toBe(false);  // outside the mission: unchanged
    expect(mission2HidesNavPanel(false, false)).toBe(false);
  });
});

describe('mission 2 passenger seat + speeding line', () => {
  it('seatWorld leans the seat sideways in a turn, centred behind the rider', async () => {
    const { seatWorld } = await import('../src/mission2');
    const c = { x: 100, y: 2, z: 200 };
    const flat = seatWorld(c, 0, 0, 0, [0, 0.92, 0.78]);
    expect(flat.x).toBeCloseTo(100); expect(flat.y).toBeCloseTo(2.92); expect(flat.z).toBeCloseTo(200.78);
    const lean = seatWorld(c, 0, 0, 0.6, [0, 0.92, 0.78]);   // rolled into a turn
    expect(Math.abs(lean.x - 100)).toBeGreaterThan(0.4);      // the seat moves with the lean
    expect(lean.y).toBeLessThan(flat.y);
  });
  it('speeding line mentions the package only after pickup, all companions', async () => {
    const { fastLine, VOICES } = await import('../src/mission2');
    for (const v of Object.values(VOICES)) {
      expect(fastLine(v, 'none')).toBe(v.fastBefore);
      expect(fastLine(v, 'none')).not.toMatch(/in grembo/);
      expect(fastLine(v, 'evidence')).toBe(v.fast);
      expect(fastLine(v, 'copy')).toBe(v.fast);
    }
  });
});

describe('mission 2 objective label on touch', () => {
  it('phones tap the pill instead of pressing E', () => {
    expect(objectiveLabel('Vai a Piazza Pegli e prendi il pacco (E)', true))
      .toBe('Vai a Piazza Pegli e prendi il pacco — tocca qui');
    expect(objectiveLabel('Vai a Piazza Pegli e prendi il pacco (E)', false))
      .toBe('Vai a Piazza Pegli e prendi il pacco (E)');
    expect(objectiveLabel('Porta il pacco ai Carabinieri', true))
      .toBe('Porta il pacco ai Carabinieri');
  });
});

describe('mission 2 passenger does not drive the vehicle herself', () => {
  it('no world collider while seated in the player vehicle; solid on foot and in her own', async () => {
    const { npcWorldCollider } = await import('../src/musenpc');
    const spot = { x: 10, y: 1, z: 20 };
    const foot = { vehicle: null, vehicleX: 0, vehicleZ: 0, rideSeat: null, heliSeat: null, scooterPassenger: false };
    expect(npcWorldCollider(foot, spot)).toEqual({ x: 10, z: 20, r: 0.35, top: 2.8 });
    expect(npcWorldCollider({ ...foot, rideSeat: {} }, spot)).toBeNull();          // car passenger seat
    expect(npcWorldCollider({ ...foot, scooterPassenger: true }, spot)).toBeNull(); // behind the rider
    expect(npcWorldCollider({ ...foot, heliSeat: {} }, spot)).toBeNull();
    const own = { ...foot, vehicle: 'car' as const, vehicleX: 5, vehicleZ: 6 };
    expect(npcWorldCollider(own, spot)).toEqual({ x: 5, z: 6, r: 1.6, top: 2.8 });
  });

  it('scooter and car stay put with no input, passenger aboard; the old circle shoved them', async () => {
    const { readFileSync } = await import('node:fs');
    const { Car, NO_CONTROLS } = await import('../src/car/physics');
    const { Colliders } = await import('../src/colliders');
    const { npcWorldCollider } = await import('../src/musenpc');
    const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8'));
    for (const [kind, seat] of [['scooter', [0, 0.78]], ['tonda', [0.375, -0.05]]] as const) {
      for (const passengerCircle of [true, false]) {
        const col = new Colliders();
        const world = { ground: () => 0, push: (x: number, z: number, y: number, r: number) => col.push(x, z, y, r) };
        const car = new Car(specs[kind]);
        car.place(0, 0, 0, world); car.engine = 'on'; car.rpm = 850;
        const brain = { vehicle: null, vehicleX: 0, vehicleZ: 0, rideSeat: {}, heliSeat: null, scooterPassenger: kind === 'scooter' };
        for (let k = 0; k < 5 * 60; k++) {
          // her seat follows the vehicle every frame, as mission2.ts glues it; the collider
          // is then set from it, as main.ts does — with the fix there is no circle at all
          const [cx, cz] = car.centre();
          const shape = passengerCircle
            ? { x: cx + seat[0], z: cz + seat[1], r: 0.35, top: 1.8 }
            : npcWorldCollider(brain, { x: cx + seat[0], y: 0, z: cz + seat[1] });
          col.set('npc:lisanna', shape ? [shape] : []);
          car.update(1 / 60, NO_CONTROLS, world);
        }
        const [cx, cz] = car.centre();
        const moved = Math.hypot(cx, cz);
        if (passengerCircle) expect(moved, `${kind} with the old passenger circle`).toBeGreaterThan(1);
        else expect(moved, `${kind} with the fix`).toBeLessThan(0.05);
      }
    }
  });
});

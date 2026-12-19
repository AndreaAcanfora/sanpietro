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
  it('speed warning at most once per mission run, however long the speeding', async () => {
    const { speedWarningDue } = await import('../src/mission2');
    expect(speedWarningDue(80, false)).toBe(true);    // first time: she warns
    expect(speedWarningDue(80, true)).toBe(false);    // already warned: never again this mission
    expect(speedWarningDue(120, true)).toBe(false);
    expect(speedWarningDue(50, false)).toBe(false);   // under the limit: no warning to spend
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

describe('mission 2 Carabinieri gate', () => {
  it('the fence opening drops only the gate quad, neighbours stand', async () => {
    const { CARABINIERI_FENCE_OPENING } = await import('../src/details');
    const { inRing } = await import('../src/decks');
    // generated fence quad at the gate: z -1088.5..-1085.5, triangle centroids:
    expect(inRing(CARABINIERI_FENCE_OPENING, 3317.96, -1086.52)).toBe(true);
    expect(inRing(CARABINIERI_FENCE_OPENING, 3318.05, -1087.51)).toBe(true);
    // neighbouring quads either side stay:
    expect(inRing(CARABINIERI_FENCE_OPENING, 3318.24, -1089.48)).toBe(false);
    expect(inRing(CARABINIERI_FENCE_OPENING, 3317.36, -1083.63)).toBe(false);
    // the officer's gate waypoint sits in the opening, his post inside the fence
    expect(inRing(CARABINIERI_FENCE_OPENING, M2.gate.x, M2.gate.z)).toBe(true);
    expect(M2.officerInside.x).toBeGreaterThan(M2.gate.x);
  });
});

describe('mission 2 Carabinieri exchange (Andrea photo, 19 Dec 2026)', () => {
  it('officer comes out, takes the package, says aspetta un attimo, leaves, returns with the copy', async () => {
    const THREE = await import('three');
    const { Mission2 } = await import('../src/mission2');
    // minimal DOM: Mission2 builds its panel/HUD and canvas textures in the constructor
    const el = (): Record<string, unknown> => ({
      hidden: false, textContent: '', innerHTML: '', style: {}, className: '', id: '', type: '',
      classList: { add: () => {}, remove: () => {} },
      append: () => {}, appendChild: () => {}, addEventListener: () => {}, querySelector: () => null,
      getContext: () => new Proxy({}, { get: () => () => {} }),
    });
    const g = globalThis as Record<string, unknown>;
    const saved = { document: g.document, addEventListener: g.addEventListener, localStorage: g.localStorage };
    g.document = { createElement: () => el(), body: { appendChild: () => {} } };
    g.addEventListener = () => {};
    g.localStorage = store();
    try {
      const said: [string, string][] = [];
      const player = { x: 3000, y: 11.4, z: -700, yaw: -1.57, fly: false, dead: false, driving: false,
        kind: '', speed: 0, carX: 0, carY: 0, carZ: 0, carYaw: 0, carPitch: 0, carRoll: 0, carSeat: null };
      const companion = { persona: { id: 'lisanna', name: 'Lisanna' }, say: () => {}, root: new THREE.Group(),
        brain: { x: 3002, z: -699, dead: false, mode: 'mission', vehicle: null, missionEligible: true,
          missionOwner: 'pacco', scooterPassenger: false, rideSeat: null, sitting: false, barPhase: null,
          heading: 0, speed: 0 } };
      const m = new Mission2({
        scene: new THREE.Scene(), heightAt: () => 9.7,
        safeSpot: (x: number, z: number) => ({ x, z }),
        player: () => player, free: () => true, firstDone: () => true,
        companions: () => [companion] as never,
        reserve: async () => true, release: () => {},
        makeNpc: () => {   // like MuseNpc: root hidden beyond 220 m
          const root = new THREE.Group(); root.visible = false;
          return { root, say: () => {},
            brain: { x: 0, z: 0, mode: 'stop', heading: 0, speed: 0 },
            update: (_dt: number, px: number, pz: number) => {
              root.visible = Math.hypot(3323 - px, -1087 - pz) < 220; } } as never;
        },
        profileName: () => 'Andrea', say: (msg: string, name: string) => said.push([name, msg]),
        navigate: () => {}, clearNav: () => {}, carveGate: () => {}, sitAt: () => {}, touch: false,
      } as never);
      const anyM = m as unknown as { npc: unknown; granted: boolean; setPhase: (p: string) => void };
      anyM.npc = companion; anyM.granted = true;
      anyM.setPhase('toCarabinieri');            // officer created while the player is far away
      for (let i = 0; i < 40; i++) m.update(0.25);
      expect(m.state.officerPos).toEqual({ x: M2.officerInside.x, z: M2.officerInside.z });
      player.x = 3310; player.z = -1087;          // Andrea arrives at the fence
      const trail: string[] = [];
      for (let i = 0; i < 800 && m.state.phase !== 'toSea'; i++) {
        m.update(0.25);
        const key = `${m.state.phase}|${m.state.carrying}|${m.state.officerCarrying}`;
        if (trail[trail.length - 1] !== key) trail.push(key);
      }
      expect(m.state.phase).toBe('toSea');
      expect(m.state.carrying).toBe('copy');
      expect(trail).toContain('swap|none|evidence');   // he took it and left with it
      expect(trail).toContain('swap|none|copy');       // he came back with the other one
      const officerLines = said.filter(([n]) => n === 'Carabiniere').map(([, s]) => s);
      expect(officerLines[0]).toBe('Un momento, vengo io.');
      expect(officerLines).toContain('Aspetta un attimo.');
      expect(officerLines.indexOf('Aspetta un attimo.'))
        .toBeLessThan(officerLines.findIndex((s) => s.includes('Buttatelo in mare')));
    } finally {
      g.document = saved.document; g.addEventListener = saved.addEventListener; g.localStorage = saved.localStorage;
    }
  });
});

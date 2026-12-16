import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressedToMuse, addressedToNpc, MuseBrain, museReply, barApproach, barAt, barEntry, barTableCount, barPairForTurn, barTurnSeed, barVenueForTurn, boardTimeoutS, BAR_GO_TIMEOUT_S, BAR_PAIRS, MUSE_WANDER, NPC_BARS, NPC_GENTLE_DECEL, NPC_PERSONAS, NPC_THINKING_LINES, NPC_THINKING_MS, NPC_TRIPS, NpcThinking, npcSkidK, NPC_MIN_GAP, parseMuseCommand, separationSteer, type NpcVehicle } from '../src/musenpc';
import { SPAWNS } from '../src/combat';
describe('Muse NPC commands', () => {
  it('recognises being addressed', () => {
    expect(addressedToMuse('Muse seguimi')).toBe('seguimi');
    expect(addressedToMuse('@muse, vai al faro')).toBe('vai al faro');
    expect(addressedToMuse('Lisanna seguimi')).toBe('seguimi');
    expect(addressedToMuse('ciao a tutti')).toBeNull();
  });
  it('recognises the other ten companions with distinct looks and routes (#311)', () => {
    expect(addressedToNpc('Valeria seguimi')).toMatchObject({ id: 'valeria', rest: 'seguimi' });
    expect(addressedToNpc('fermati, Elena')).toMatchObject({ id: 'elena', rest: 'fermati' });
    expect(addressedToNpc('Sara vai alla statua')).toMatchObject({ id: 'sara', rest: 'vai alla statua' });
    expect(addressedToMuse('Valeria seguimi')).toBeNull();
    const companions = NPC_PERSONAS.slice(1);
    expect(companions.map((p) => p.name)).toEqual(['Valeria', 'Elena', 'Sara', 'Rossana', 'Carla', 'Francesca', 'Giada', 'Daniela', 'Giulia', 'Carolina']);
    expect(new Set(NPC_PERSONAS.map((p) => p.character)).size).toBe(4);
    expect(new Set(companions.map((p) => JSON.stringify(p.route))).size).toBe(10);
    for (const p of companions) {
      const b = new MuseBrain(p.route, p.start), x0 = b.x, z0 = b.z;
      for (let i = 0; i < 600; i++) b.step(0.1, null);
      expect(Math.hypot(b.x - x0, b.z - z0)).toBeGreaterThan(3);
    }
  });
  it('parses Italian commands', () => {
    expect(parseMuseCommand('seguimi').k).toBe('follow');
    expect(parseMuseCommand('vieni').k).toBe('come');
    expect(parseMuseCommand('vieni qui').k).toBe('come');
    expect(parseMuseCommand('fermati').k).toBe('stop');
    expect(parseMuseCommand('vai al faro')).toMatchObject({ k: 'goto', place: { id: 'faro' } });
    expect(parseMuseCommand('teletrasportati da me').k).toBe('teleport');
    expect(parseMuseCommand('vola').k).toBe('fly');
    expect(parseMuseCommand('atterra').k).toBe('land');
    expect(parseMuseCommand('balla')).toMatchObject({ k: 'emote', emote: 'dance' });
    expect(parseMuseCommand('metti una panchina qui')).toMatchObject({ k: 'place', asset: 'bench_lungomare' });
    expect(parseMuseCommand('sistema questo muro').k).toBe('unknown');
    expect(parseMuseCommand('ammazzare Roy')).toMatchObject({ k: 'hunt', target: 'roy' });
    expect(parseMuseCommand('uccidi Roy')).toMatchObject({ k: 'hunt', target: 'roy' });
    expect(parseMuseCommand('spara a Roy')).toMatchObject({ k: 'hunt', target: 'roy' });
    expect(parseMuseCommand('uccidimi')).toMatchObject({ k: 'hunt', target: '__self__' });
    expect(parseMuseCommand('sparami')).toMatchObject({ k: 'hunt', target: '__self__' });
    expect(parseMuseCommand('combatti con me')).toMatchObject({ k: 'hunt', target: '__self__' });
    expect(parseMuseCommand('lascia stare')).toEqual({ k: 'stop' });
    expect(parseMuseCommand('prendi lo scooter')).toEqual({ k: 'trip', vehicle: 'scooter' });
    expect(parseMuseCommand('fai un giro in macchina')).toEqual({ k: 'trip', vehicle: 'car' });
    expect(parseMuseCommand('prendi la barca')).toEqual({ k: 'trip', vehicle: 'boat' });
    // redo the first flight mission (Andrea/admin only, enforced in main.ts)
    expect(parseMuseCommand('rifai missione volo')).toEqual({ k: 'refly' });
    expect(parseMuseCommand('rifai la missione')).toEqual({ k: 'refly' });
    expect(parseMuseCommand('voglio rifare la missione di volo')).toEqual({ k: 'refly' });
    expect(parseMuseCommand('riproponimi i cerchi')).toEqual({ k: 'refly' });
    expect(parseMuseCommand('vola')).toEqual({ k: 'fly' });   // plain fly is still the NPC flying
  });
  it('wanders, follows and teleports', () => {
    const b = new MuseBrain(); const x0 = b.x;
    for (let i = 0; i < 600; i++) b.step(0.1, null);
    expect(Math.hypot(b.x - x0, b.z + 628)).toBeGreaterThan(5);
    b.command({ k: 'teleport' }, { x: 100, z: 200 });
    expect([b.x, b.z]).toEqual([101.5, 201.5]);
    b.command({ k: 'follow' }, { x: 120, z: 200 });
    for (let i = 0; i < 300; i++) b.step(0.1, { x: 120, z: 200 });
    expect(Math.hypot(b.x - 120, b.z - 200)).toBeLessThan(3);
  });
  it('pathfinds around a building instead of bumping into it', () => {
    const b = new MuseBrain([[0, 0], [30, 0]], 0);
    b.command({ k: 'goto', place: { id: 'x', name: 'x', x: 30, z: 0, aliases: [] } }, { x: 0, z: 0 });
    // a wall at x=10, z from -5 to 5: x may not pass 9.7 while beside it
    const collide = (x: number, z: number, px: number): [number, number] => {
      const cz = Math.max(-5, Math.min(5, z)), dx = x - 10, dz = z - cz, d = Math.hypot(dx, dz);
      if (d >= 0.3) return [x, z];
      const side = px < 10 ? -1 : 1;
      return d < 1e-6 ? [10 + side * 0.3, z] : [10 + (dx / d) * 0.3, cz + (dz / d) * 0.3];
    };
    // the foot graph route around the south end of the wall
    const routeTo = () => [{ x: 5, z: 8 }, { x: 15, z: 8 }, { x: 30, z: 0 }];
    let minWallDist = Infinity, bumps = 0, px = b.x, pz = b.z;
    for (let i = 0; i < 3000 && b.mode !== 'stop'; i++) {
      b.step(0.1, null, null, collide, routeTo);
      if (b.speed > 0 && Math.hypot(b.x - px, b.z - pz) < 0.005) bumps++;
      px = b.x; pz = b.z;
      minWallDist = Math.min(minWallDist, Math.hypot(b.x - 10, b.z - Math.max(-5, Math.min(5, b.z))));
    }
    expect(minWallDist).toBeGreaterThanOrEqual(0.29);
    expect(bumps).toBeLessThan(10);   // no repeated bumping against the wall
    expect(b.x).toBeGreaterThan(25);
  });
  it('skips unreachable wander waypoints and steps out of a building', () => {
    const b = new MuseBrain([[0, 0], [30, 0], [0, 30]], 0);
    const collide = (x: number, z: number): [number, number] =>
      Math.hypot(x, z) < 2 ? [x + 2, z] : [x, z];   // inside a building at the origin
    b.step(0.1, null, null, collide, () => null);
    expect(Math.hypot(b.x, b.z)).toBeGreaterThanOrEqual(2);   // unstuck, outside
    for (let i = 0; i < 200; i++) b.step(0.1, null, null, collide, () => null);
    expect(b.speed).toBe(0);   // unreachable goals are skipped/paused, never pushed against
  });
  it('hunts a prey and stops on command', () => {
    const b = new MuseBrain();
    b.command({ k: 'hunt', target: 'roy' }, { x: 0, z: 0 });
    for (let i = 0; i < 300; i++) b.step(0.1, null, { x: 3444, z: -628 });
    expect(b.mode).toBe('hunt');
    expect(Math.hypot(b.x - 3444, b.z + 628)).toBeLessThan(18);   // in shooting range, strafing, facing the prey
    b.command({ k: 'stop' }, { x: 0, z: 0 });
    expect(b.mode).toBe('stop'); expect(b.prey).toBe('');
  });
  it('takes a scooter, a car and a boat for a loop, parks and walks again', () => {
    for (const vehicle of ['scooter', 'car', 'boat'] as NpcVehicle[]) {
      const b = new MuseBrain();
      b.command({ k: 'trip', vehicle }, { x: 3404, z: -628 });
      const phases = new Set<string>(); let maxSpeed = 0, rode = 0, px = b.x, pz = b.z;
      // a fake car road: an L-shaped polyline; a land ride must stay exactly on its segments
      const road = (x: number, z: number, tx: number, tz: number) =>
        [{ x, z }, { x: tx, z }, { x: tx, z: tz }];
      const legs: { x: number; z: number }[] = [];
      { let [cx, cz] = NPC_TRIPS[vehicle].board;
        for (const [ax, az] of [...NPC_TRIPS[vehicle].loop, NPC_TRIPS[vehicle].board]) { legs.push(...road(cx, cz, ax, az)); cx = ax; cz = az; } }
      // distance from the road line itself: a vehicle steers along it (pure pursuit), so
      // it may run a little wide inside a sharp corner, but never leave the carriageway
      const offRoad = (x: number, z: number) => Math.min(...legs.slice(1).map((q, i) => {
        const a = legs[i], dx = q.x - a.x, dz = q.z - a.z, l2 = dx * dx + dz * dz;
        const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
        return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
      }));
      let maxOff = 0, maxLat = 0, minFwd = 1, maxYawRate = 0;
      for (let i = 0; i < 6000 && b.vehicle; i++) {
        const wasRide = b.tripPhase === 'ride', vx = b.vehicleX, vz = b.vehicleZ, vh = b.vehicleHeading;
        b.step(0.1, null, null, undefined, undefined, road);
        if (vehicle !== 'boat' && b.tripPhase === 'ride') maxOff = Math.max(maxOff, offRoad(b.vehicleX, b.vehicleZ));
        if (wasRide && b.tripPhase === 'ride') {
          // the movement is forwards along the nose: no sideways slide, no backwards drift
          const dx = b.vehicleX - vx, dz = b.vehicleZ - vz, d = Math.hypot(dx, dz);
          if (d > 1e-6) {
            const fx = -Math.sin(vh), fz = -Math.cos(vh), rx = Math.cos(vh), rz = -Math.sin(vh);
            maxLat = Math.max(maxLat, Math.abs((dx * rx + dz * rz) / d));
            minFwd = Math.min(minFwd, (dx * fx + dz * fz) / d);
          }
          let dh = b.vehicleHeading - vh; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          maxYawRate = Math.max(maxYawRate, Math.abs(dh) / 0.1);
        }
        if (b.tripPhase) phases.add(b.tripPhase);
        maxSpeed = Math.max(maxSpeed, b.speed);
        if (b.tripPhase === 'ride') rode += Math.hypot(b.x - px, b.z - pz);
        px = b.x; pz = b.z;
      }
      expect([...phases]).toEqual(expect.arrayContaining(['board', 'mount', 'ride', 'dismount']));
      expect(rode).toBeGreaterThan(vehicle === 'boat' ? 150 : 100);                       // a real loop, not a shuffle
      expect(maxSpeed).toBeLessThanOrEqual(NPC_TRIPS[vehicle].pace + 0.01);   // ordinary town speed
      expect(maxOff).toBeLessThan(2.6);        // on the road line, corners included (boat excepted)
      expect(minFwd).toBeGreaterThan(0.99);    // never backwards while driving forwards
      expect(maxLat).toBeLessThan(0.08);       // never sliding sideways (the arc of a turn at 10 Hz)
      expect(maxYawRate).toBeLessThan(1.1);    // a turn rate a car/scooter can really do
      expect(b.vehicle).toBeNull(); expect(b.mode).toBe('wander');            // parked, back on foot
      expect(Math.hypot(b.x - NPC_TRIPS[vehicle].board[0], b.z - NPC_TRIPS[vehicle].board[1])).toBeLessThan(4);
    }
  });
  it('brakes like a player: gentle slowing leaves no marks, a slammed stop does', () => {
    // the skid threshold itself: ordinary bend/parking braking never marks the road
    expect(npcSkidK(NPC_GENTLE_DECEL, 7)).toBe(0);
    expect(npcSkidK(4.4, 7)).toBe(0);
    expect(npcSkidK(7.5, 1)).toBe(0);          // too slow to mark
    expect(npcSkidK(7.5, 7)).toBeGreaterThan(0.9);
    const road = (x: number, z: number, tx: number, tz: number) => [{ x, z }, { x: tx, z }, { x: tx, z: tz }];
    const rideFast = () => {
      const b = new MuseBrain();
      b.command({ k: 'trip', vehicle: 'car' }, { x: 3404, z: -628 });
      for (let i = 0; i < 3000 && !(b.tripPhase === 'ride' && b.speed > 5.5); i++) b.step(0.05, null, null, undefined, undefined, road);
      expect(b.tripPhase).toBe('ride'); expect(b.speed).toBeGreaterThan(5.5);
      return b;
    };
    // a sudden "fermati" at speed: hard decel, brake pedal down, stops short, gets off there
    const b = rideFast();
    const at = { x: b.vehicleX, z: b.vehicleZ };
    b.command({ k: 'stop' }, { x: 0, z: 0 });
    let maxDecel = 0, maxBrake = 0, maxSkid = 0;
    for (let i = 0; i < 400 && b.vehicle; i++) {
      b.step(0.05, null, null, undefined, undefined, road);
      maxDecel = Math.max(maxDecel, b.vehicleDecel); maxBrake = Math.max(maxBrake, b.vehicleBrake);
      maxSkid = Math.max(maxSkid, npcSkidK(b.vehicleDecel, b.speed));
    }
    expect(maxDecel).toBeGreaterThan(4.5);     // a real slam, past the skid threshold
    expect(maxBrake).toBeGreaterThan(0.8);
    expect(maxSkid).toBeGreaterThan(0.4);      // sgommate on the asphalt
    expect(b.vehicle).toBeNull();
    expect(Math.hypot(b.x - at.x, b.z - at.z)).toBeLessThan(12);   // stopped where she braked, no teleport to the board point
    // somebody standing in the road ahead: she brakes hard and holds, then goes when clear
    const c = rideFast();
    const fx = -Math.sin(c.vehicleHeading), fz = -Math.cos(c.vehicleHeading);
    const inRoad = { x: c.vehicleX + fx * 9, z: c.vehicleZ + fz * 9 };
    let cDecel = 0;
    for (let i = 0; i < 200 && c.speed > 0.3; i++) { c.step(0.05, inRoad, null, undefined, undefined, road); cDecel = Math.max(cDecel, c.vehicleDecel); }
    expect(cDecel).toBeGreaterThan(4.5);
    expect(c.speed).toBeLessThanOrEqual(0.3);
    expect(Math.hypot(c.vehicleX - inRoad.x, c.vehicleZ - inRoad.z)).toBeGreaterThan(1.5);   // stopped before them
  });
  it('goes for a ride on its own now and then, and a command interrupts it safely', () => {
    const b = new MuseBrain(NPC_PERSONAS[0].route, NPC_PERSONAS[0].start);
    let rode = false;
    for (let i = 0; i < 3000 && !rode; i++) { b.step(0.1, null, null, undefined, undefined, (x, z, tx, tz) => [{ x, z }, { x: tx, z: tz }]); rode = b.tripPhase === 'ride'; }
    expect(rode).toBe(true);
    const boat = new MuseBrain();
    boat.command({ k: 'trip', vehicle: 'boat' }, { x: 3404, z: -628 });
    for (let i = 0; i < 3000 && boat.tripPhase !== 'ride'; i++) boat.step(0.1, null);
    boat.command({ k: 'follow' }, { x: 3404, z: -628 });
    expect(boat.vehicle).toBeNull();
    expect(Math.hypot(boat.x - NPC_TRIPS.boat.board[0], boat.z - NPC_TRIPS.boat.board[1])).toBeLessThan(1);   // ashore, not left swimming
  });
  it('can be shot by the player: health, death, respawn, regen', () => {
    const b = new MuseBrain();
    expect(b.hurt(25)).toBe(false); expect(b.hp).toBe(75);
    for (let i = 0; i < 100; i++) b.step(0.1, null);   // 10 s: regen after 5 s
    expect(b.hp).toBeGreaterThan(90);
    b.hp = 100;
    for (let i = 0; i < 3; i++) expect(b.hurt(25)).toBe(false);
    expect(b.hurt(25)).toBe(true);                     // fourth body shot kills, as players
    expect(b.dead).toBe(true); expect(b.hp).toBe(0);
    b.command({ k: 'follow' }, { x: 0, z: 0 });        // dead: commands ignored
    expect(b.mode).not.toBe('follow');
    for (let i = 0; i < 60; i++) b.step(0.1, null);    // respawn after 5 s at her stroll start
    expect(b.dead).toBe(false); expect(b.hp).toBe(100); expect(b.mode).toBe('wander');
    expect(SPAWNS.some((sp) => Math.hypot(b.x - sp.x, b.z - sp.z) < 6)).toBe(true);   // a random player spawn
  });
  it('dying in a car seat frees the seat: no stale rideSeat after death or respawn (#317)', () => {
    const b = new MuseBrain();
    b.rideSeat = { x: 1, y: 2, z: 3, heading: 0, pitch: 0, roll: 0, clip: 'car_sit_r' };
    b.scooterPassenger = true;
    expect(b.hurt(100)).toBe(true);                    // inside the exploding car, like the driver
    expect(b.dead).toBe(true);
    expect(b.rideSeat).toBeNull(); expect(b.scooterPassenger).toBe(false); expect(b.heliSeat).toBeNull();
    for (let i = 0; i < 60; i++) b.step(0.1, null);    // respawn
    expect(b.dead).toBe(false); expect(b.rideSeat).toBeNull(); expect(b.mode).toBe('wander');
  });
});

describe('NPC personalities, memory, passenger, smarter fight', () => {
  it('each persona has a trait, hello and lines', () => {
    for (const p of NPC_PERSONAS) { expect(p.trait.length).toBeGreaterThan(5); expect(p.hello).toContain('Ciao'); expect(p.lines.length).toBe(3); }
    expect(new Set(NPC_PERSONAS.map((p) => p.trait)).size).toBe(11);
  });
  it('eleven companions: unique ids/names/looks, chat, thinking, bar rota (#311)', () => {
    expect(NPC_PERSONAS.length).toBe(11);
    expect(new Set(NPC_PERSONAS.map((p) => p.id)).size).toBe(11);
    expect(new Set(NPC_PERSONAS.map((p) => p.name)).size).toBe(11);
    expect(new Set(NPC_PERSONAS.map((p) => p.tint)).size).toBe(11);
    expect(new Set(NPC_PERSONAS.map((p) => p.colour)).size).toBe(11);
    for (const p of NPC_PERSONAS) {
      expect(addressedToNpc(`${p.name} seguimi`)).toMatchObject({ id: p.id, rest: 'seguimi' });
      expect(addressedToNpc(`fermati, ${p.name}`)).toMatchObject({ id: p.id, rest: 'fermati' });
      expect(NPC_THINKING_LINES[p.id]?.length).toBeGreaterThan(2);
      expect(museReply({ k: 'talk', topic: 'who' }, 'Andrea', p.name)).toContain(p.trait.split(',')[0]);
    }
    // bar rota: all 55 pairs, each exactly once, everybody goes out
    expect(BAR_PAIRS.length).toBe(55);
    expect(new Set(BAR_PAIRS.map(([a, b]) => [a, b].sort().join('+'))).size).toBe(55);
    for (const p of NPC_PERSONAS)
      expect(BAR_PAIRS.filter(([a, b]) => a === p.id || b === p.id).length).toBe(10);
    const free = NPC_PERSONAS.map((p) => p.id);
    expect(barPairForTurn(0, free)).toEqual(BAR_PAIRS[0]);
    expect(barPairForTurn(54, free)).toEqual(BAR_PAIRS[54]);
  });
  it('small talk is answered in character, not sent to the inbox', () => {
    expect(parseMuseCommand('come stai')).toEqual({ k: 'talk', topic: 'how' });
    expect(parseMuseCommand('chi sei')).toEqual({ k: 'talk', topic: 'who' });
    expect(parseMuseCommand('grazie')).toEqual({ k: 'talk', topic: 'thanks' });
    expect(museReply({ k: 'talk', topic: 'who' }, 'Andrea', 'Sara')).toContain('meccanica');
    expect(museReply({ k: 'greet' }, 'Andrea', 'Valeria', 3)).toContain('di nuovo');
  });
  it('remembers players she met', () => {
    const b = new MuseBrain();
    expect(b.meet('Andrea')).toBe(1); expect(b.meet('Andrea')).toBe(2); expect(b.meet('Roy')).toBe(1);
  });
  it('passenger follows the driver closely and gets out', () => {
    expect(parseMuseCommand('sali in auto come passeggera')).toEqual({ k: 'passenger' });
    expect(parseMuseCommand('scendi')).toEqual({ k: 'getout' });
    const b = new MuseBrain(); b.command({ k: 'passenger' }, { x: b.x + 30, z: b.z });
    for (let i = 0; i < 200; i++) b.step(0.1, { x: b.x + 5, z: b.z });
    expect(b.mode).toBe('passenger');
    b.command({ k: 'getout' }, { x: b.x, z: b.z }); expect(b.mode).toBe('wander');
  });
  it('passenger in the player helicopter stays glued to her seat through a turn', () => {
    const b = new MuseBrain(); b.command({ k: 'passenger' }, { x: b.x, z: b.z });
    // the game hands her the seat's world place every frame as the helicopter turns right and banks
    for (let i = 0; i < 50; i++) {
      const yaw = -i * 0.03;
      b.heliSeat = { x: 3796 + Math.sin(yaw) * 1.4, z: -835 + Math.cos(yaw) * 1.4, heading: yaw, pitch: -0.08, roll: 0.3, alt: 24 };
      b.step(0.1, { x: 3796, z: -835 });
      expect(b.x).toBe(b.heliSeat.x); expect(b.z).toBe(b.heliSeat.z);
      expect(b.heading).toBe(yaw); expect(b.alt).toBe(24); expect(b.speed).toBe(0);
    }
  });
  it('hunting holds a firing band and strafes instead of standing still', () => {
    const b = new MuseBrain(); b.x = 0; b.z = 0;
    b.command({ k: 'hunt', target: 'roy' }, { x: 0, z: 0 });
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) { b.step(0.1, null, { x: 30, z: 0 }); seen.add(`${Math.round(b.x)},${Math.round(b.z)}`); }
    const d = Math.hypot(b.x - 30, b.z);
    expect(d).toBeGreaterThan(6); expect(d).toBeLessThan(18);
    expect(seen.size).toBeGreaterThan(10);
  });
  it('routine pauses with an emote while strolling', () => {
    const b = new MuseBrain(); let emoted = false;
    for (let i = 0; i < 1200; i++) { b.step(0.1, null); if (b.emote) emoted = true; }
    expect(emoted).toBe(true);
  });
});

describe('NPC helicopter tour', () => {
  it('prendi elicottero parses and the ride climbs, cruises and lands back', () => {
    expect(parseMuseCommand('prendi elicottero')).toEqual({ k: 'trip', vehicle: 'helicopter' });
    const b = new MuseBrain();
    b.x = 3794; b.z = -833;
    b.command({ k: 'trip', vehicle: 'helicopter' }, { x: b.x, z: b.z });
    let maxAlt = 0;
    for (let i = 0; i < 4000 && b.vehicle; i++) { b.step(0.1, null); maxAlt = Math.max(maxAlt, b.vehicleAlt); }
    expect(maxAlt).toBeGreaterThan(20);
    expect(b.vehicle).toBeNull();
    expect(b.alt).toBe(0);
  });
});

describe('NPC thinking before an off-script answer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it('che ore sono is off-script, predefined talk stays parsed as before', () => {
    expect(parseMuseCommand('che ore sono')).toMatchObject({ k: 'unknown' });
    expect(parseMuseCommand('come stai')).toEqual({ k: 'talk', topic: 'how' });
  });
  it('silence for at least 3 s, then a thinking line, then the answer', () => {
    const said: string[] = [];
    const gate = new NpcThinking('lisanna', (t) => said.push(t), () => 0);
    gate.ask();
    vi.advanceTimersByTime(NPC_THINKING_MS - 1);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual(['mmm fammi pensare']);
    gate.answer(() => said.push('Sono le dieci.'));
    expect(said).toEqual(['mmm fammi pensare', 'Sono le dieci.']);
    expect(gate.pending).toBe(false);
  });
  it('an answer ready early is held until after the thinking line', () => {
    const said: string[] = [];
    const gate = new NpcThinking('lisanna', (t) => said.push(t), () => 0);
    gate.ask();
    vi.advanceTimersByTime(500);
    gate.answer(() => said.push('Sono le dieci.'));
    expect(said).toEqual([]);
    vi.advanceTimersByTime(NPC_THINKING_MS - 500);
    expect(said).toEqual(['mmm fammi pensare', 'Sono le dieci.']);
  });
  it('queued questions do not stack thinking lines, and the line varies', () => {
    const said: string[] = [];
    const gate = new NpcThinking('sara', (t) => said.push(t), () => 0);
    gate.ask(); gate.ask(); gate.ask();
    vi.advanceTimersByTime(NPC_THINKING_MS * 3);
    expect(said).toHaveLength(1);
    gate.answer(() => said.push('risposta'));
    gate.ask();
    vi.advanceTimersByTime(NPC_THINKING_MS);
    expect(said).toHaveLength(3);
    expect(said[2]).not.toBe(said[0]);
    expect(NPC_THINKING_LINES.sara).toContain(said[2]);
  });
  it('a spontaneous answer with nothing pending is immediate, and a lost answer reopens the gate', () => {
    const said: string[] = [];
    const gate = new NpcThinking('elena', (t) => said.push(t), () => 0);
    gate.answer(() => said.push('eccomi'));
    expect(said).toEqual(['eccomi']);
    gate.ask();
    vi.advanceTimersByTime(NPC_THINKING_MS);
    expect(said).toHaveLength(2);
    vi.advanceTimersByTime(5 * 60_000);
    expect(gate.pending).toBe(false);
    gate.ask();
    vi.advanceTimersByTime(NPC_THINKING_MS);
    expect(said).toHaveLength(3);
    expect(said[2]).not.toBe(said[1]);
  });
});

describe('NPC anti-stuck and bar pairs', () => {
  it('bar registry: five venues, fixed tables, two fixed chairs facing each other across/round the table', () => {
    expect(NPC_BARS.map((b) => b.id)).toEqual(['cipollina', 'napoleone', '1738', 'fontana', 'partenope']);
    for (const bar of NPC_BARS) {
      const [a, b] = bar.chairs;
      // chairs on opposite sides of the table, a chair's distance from it
      const da = Math.hypot(a[0] - bar.table[0], a[1] - bar.table[1]);
      const db = Math.hypot(b[0] - bar.table[0], b[1] - bar.table[1]);
      expect(da).toBeGreaterThan(0.45); expect(da).toBeLessThan(1.1);
      expect(db).toBeGreaterThan(0.45); expect(db).toBeLessThan(1.1);
      const dot = ((a[0] - bar.table[0]) * (b[0] - bar.table[0]) + (a[1] - bar.table[1]) * (b[1] - bar.table[1])) / (da * db);
      expect(dot).toBeLessThan(0.2);   // opposite, 120 degrees, or adjacent at La Fontana (#356): facing the table and each other
      const ap = barApproach(bar, 0);
      expect(Math.hypot(ap.x - bar.table[0], ap.z - bar.table[1])).toBeGreaterThan(da);   // approach behind the chair
    }
    expect(parseMuseCommand('vai al bar con Sara')).toMatchObject({ k: 'bar', partner: 'sara' });
    expect(parseMuseCommand('vai alla Cipollina con Elena')).toMatchObject({ k: 'bar', partner: 'elena', venue: { id: 'cipollina' } });
    expect(parseMuseCommand('sedetevi al 1738')).toMatchObject({ k: 'bar', venue: { id: '1738' } });
    expect(parseMuseCommand('vai al faro')).toMatchObject({ k: 'goto', place: { id: 'faro' } });
  });
  it('walks to the fixed chair, sits facing the table, stands and strolls again', () => {
    const bar = NPC_BARS[3];   // Fontana
    const a = new MuseBrain([[3395, -610], [3404, -628]], 0);
    const b = new MuseBrain([[3402, -610], [3404, -628]], 0);
    a.startBar(bar, 0, 'sara', 20); b.startBar(bar, 1, 'lisanna', 20);
    let satA = false, satB = false;
    for (let i = 0; i < 3000; i++) {
      a.step(0.1, null); b.step(0.1, null);
      if (a.barPhase === 'sit') { satA = true; expect([a.x, a.z]).toEqual(bar.chairs[0]); }
      if (b.barPhase === 'sit') { satB = true; expect([b.x, b.z]).toEqual(bar.chairs[1]); }
      if (satA && satB && a.mode === 'wander' && b.mode === 'wander') break;
    }
    expect(satA && satB).toBe(true);
    expect(a.mode).toBe('wander'); expect(b.mode).toBe('wander');   // stood up and left
  });
  it('never sits on a chair removed/moved in the editor (#310)', () => {
    const a = new MuseBrain([[3400, -690], [3410, -700]], 0);
    a.seatAvailable = () => false;
    expect(a.startBar(NPC_BARS[1], 0, 'sara')).toBe(false);
    expect(a.mode).not.toBe('bar');
    // and if the chair goes while she is seated, she stands and leaves
    const b = new MuseBrain([[3400, -690], [3410, -700]], 0);
    let intact = true;
    b.seatAvailable = () => intact;
    expect(b.startBar(NPC_BARS[1], 1, 'lisanna', 600)).toBe(true);
    b.x = NPC_BARS[1].chairs[1][0]; b.z = NPC_BARS[1].chairs[1][1];
    b.barPhase = 'sit'; b.mode = 'bar';
    intact = false;
    for (let i = 0; i < 200 && b.mode === 'bar'; i++) b.step(0.1, null);
    expect(b.mode).not.toBe('bar');
  });
  it('coordinate watchdog: stuck against a median, she jumps over it and gets free', () => {
    const b = new MuseBrain([[0, 0], [20, 0]], 0);
    b.command({ k: 'goto', place: { id: 'x', name: 'x', x: 20, z: 0, aliases: [] } }, { x: 0, z: 0 });
    // a low median strip at x in [4.8, 5.6]: she cannot walk through it, but can hop it
    const collide = (x: number, z: number, px: number): [number, number] =>
      x > 4.8 && x < 5.6 && Math.abs(z) < 6 ? [px < 5.2 ? 4.8 : 5.6, z] : [x, z];
    let maxHop = 0, crossed = false;
    for (let i = 0; i < 1200; i++) {
      b.step(0.1, null, null, collide);
      maxHop = Math.max(maxHop, b.hop);
      if (b.x > 6) crossed = true;
      if (b.mode === 'stop') break;
    }
    expect(maxHop).toBeGreaterThan(0.3);   // she visibly jumped
    expect(crossed).toBe(true);            // and got over / around, not stuck for good
  });
  it('if the jump does not free her, she changes direction and goes around', () => {
    const b = new MuseBrain([[0, 0], [20, 0]], 0);
    b.command({ k: 'goto', place: { id: 'x', name: 'x', x: 20, z: 0, aliases: [] } }, { x: 0, z: 0 });
    // a long wall at x=5 for z in [-6, 6]: hopping forwards lands back against it,
    // so the watchdog must detour sideways and round its end
    const collide = (x: number, z: number, px: number): [number, number] =>
      x > 4.8 && x < 5.6 && Math.abs(z) < 6 ? [px < 5.2 ? 4.8 : 5.6, z] : [x, z];
    // note: hop ignores colliders, so make the wall too thick to hop: x in [4.8, 8]
    const thick = (x: number, z: number, px: number): [number, number] =>
      x > 4.8 && x < 8 && Math.abs(z) < 6 ? [px < 6.4 ? 4.8 : 8, z] : [x, z];
    void collide;
    let stages = new Set<number>(), escaped = false;
    for (let i = 0; i < 3000; i++) {
      b.step(0.1, null, null, thick);
      stages.add(b.stuckStage);
      if (Math.abs(b.z) > 6.5 || b.x > 8.5 || b.mode === 'wander') escaped = true;
      if (escaped && b.mode !== 'goto') break;
    }
    expect(Math.max(...stages)).toBeGreaterThanOrEqual(1);
    expect(escaped).toBe(true);   // around the end, or the goal given up: never stuck
  });

  it('separation: sidesteps whoever is ahead and yields head-on', () => {
    // walking east (+x), somebody dead ahead coming west: veer to her lane side, slow down
    const head = separationSteer(0, 0, 1, 0, [{ x: 1.2, z: 0, heading: Math.PI / 2, speed: 2.2 }], 1);
    expect(Math.abs(head.dz)).toBeGreaterThan(0.3);
    expect(head.speedK).toBeLessThan(0.8);
    // nobody near: straight on at full pace
    expect(separationSteer(0, 0, 1, 0, [{ x: 9, z: 0 }], 1)).toEqual({ dx: 1, dz: 0, speedK: 1 });
    // somebody beside her inside her space: pushed away from them
    const side = separationSteer(0, 0, 1, 0, [{ x: 0, z: 1 }], 1);
    expect(side.dz).toBeLessThan(0);
  });
  it('two companions meeting head-on pass each other, never overlapping', () => {
    const a = new MuseBrain([[0, 0], [60, 0]], 0);
    const b = new MuseBrain([[60, 0], [0, 0]], 2);
    let minD = Infinity;
    for (let i = 0; i < 600; i++) {
      a.step(0.05, null, null, undefined, undefined, undefined,
        [{ id: 'b', x: b.x, z: b.z, heading: b.heading, speed: b.speed }]);
      b.step(0.05, null, null, undefined, undefined, undefined,
        [{ id: 'a', x: a.x, z: a.z, heading: a.heading, speed: a.speed }]);
      minD = Math.min(minD, Math.hypot(a.x - b.x, a.z - b.z));
    }
    expect(minD).toBeGreaterThanOrEqual(NPC_MIN_GAP - 0.05);   // a body's width, always
    expect(a.x).toBeGreaterThan(30); expect(b.x).toBeLessThan(30);   // they got past each other
  });
  it('companions on the same route walk in their own lanes, not on top of each other', () => {
    const route: [number, number][] = [[0, 0], [120, 0], [240, 0]];
    const four = [0, 1, 2, 3].map((start) => new MuseBrain(route, start));
    for (const b of four) { b.x = 0; b.z = 0; }   // all starting in the same spot, the photo's case
    let minD = Infinity;
    for (let i = 0; i < 800; i++) {
      for (const b of four) b.step(0.05, null, null, undefined, undefined, undefined,
        four.filter((o) => o !== b).map((o) => ({ x: o.x, z: o.z, heading: o.heading, speed: o.speed })));
      for (let i2 = 0; i2 < 4; i2++) for (let j = i2 + 1; j < 4; j++)
        if (i > 40) minD = Math.min(minD, Math.hypot(four[i2].x - four[j].x, four[i2].z - four[j].z));
    }
    expect(minD).toBeGreaterThanOrEqual(NPC_MIN_GAP - 0.05);
    expect(Math.max(...four.map((b) => b.x))).toBeGreaterThan(40);   // and they actually stroll on
    const lanes = four.map((b) => b.z);
    expect(Math.max(...lanes) - Math.min(...lanes)).toBeGreaterThan(0.8);   // spread across lanes
  });
  it('walks round a standing player instead of through them; following still works', () => {
    const b = new MuseBrain([[0, 0], [60, 0]], 0);
    let minD = Infinity;
    for (let i = 0; i < 600; i++) {
      b.step(0.05, { x: 30, z: 0 }, null, undefined, undefined, undefined,
        [{ id: 'local-player', player: true, x: 30, z: 0, speed: 0 }]);
      minD = Math.min(minD, Math.hypot(b.x - 30, b.z));
    }
    expect(minD).toBeGreaterThanOrEqual(NPC_MIN_GAP - 0.05);
    expect(b.x).toBeGreaterThan(35);
    // following that same player: separation must not fight the follow distance
    const f = new MuseBrain([[0, 0], [60, 0]], 0);
    f.command({ k: 'follow' }, { x: 10, z: 0 });
    for (let i = 0; i < 400; i++) f.step(0.05, { x: 10, z: 0 }, null, undefined, undefined, undefined,
      [{ id: 'local-player', player: true, x: 10, z: 0, speed: 0 }]);
    const d = Math.hypot(f.x - 10, f.z);
    expect(d).toBeGreaterThan(1.6); expect(d).toBeLessThan(3.2);
  });

  it('a bar pair still reaches the fixed chairs with separation on', () => {
    const bar = NPC_BARS[3];
    const a = new MuseBrain([[3395, -610], [3404, -628]], 0);
    const b = new MuseBrain([[3402, -610], [3404, -628]], 2);
    a.startBar(bar, 0, 'sara', 20); b.startBar(bar, 1, 'lisanna', 20);
    let satA = false, satB = false;
    for (let i = 0; i < 3000 && !(satA && satB); i++) {
      a.step(0.1, null, null, undefined, undefined, undefined, [{ id: 'sara', x: b.x, z: b.z, heading: b.heading, speed: b.speed }]);
      b.step(0.1, null, null, undefined, undefined, undefined, [{ id: 'lisanna', x: a.x, z: a.z, heading: a.heading, speed: a.speed }]);
      if (a.barPhase === 'sit') { satA = true; expect([a.x, a.z]).toEqual(bar.chairs[0]); }
      if (b.barPhase === 'sit') { satB = true; expect([b.x, b.z]).toEqual(bar.chairs[1]); }
    }
    expect(satA && satB).toBe(true);
  });
  it('La Fontana: seven tables under the fountain umbrellas, every one seats a pair (#356)', () => {
    const venue = NPC_BARS[3];
    expect(venue.id).toBe('fontana');
    expect(barTableCount(venue)).toBe(7);
    // the cafe around the fountain (3389.8, -568.6), not the statue gazebos at z=-617
    for (let i = 0; i < 7; i++) {
      const bar = barAt(venue, i);
      expect(Math.hypot(bar.table[0] - 3389.8, bar.table[1] + 568.6)).toBeLessThan(8.5);
      expect(bar.via.length).toBe(1);
    }
    // furniture colliders as the editor makes them: table box, chair circles,
    // umbrella poles, the fountain basin; walker radius 0.45 (main.ts)
    const circles: [number, number, number][] = [[3389.8, -568.6, 2.1 + 0.45]];
    for (const ang of [-1.05, -0.36, 0.36, 1.05]) {
      const r = [Math.cos(ang), Math.sin(ang)], t = [-Math.sin(ang), Math.cos(ang)];
      const u = [3389.8 + 5.2 * r[0], -568.6 + 5.2 * r[1]];
      circles.push([u[0], u[1], 0.22 + 0.45]);
      for (const side of [-1, 1]) {
        const tab = [u[0] + side * 0.72 * t[0], u[1] + side * 0.72 * t[1]];
        circles.push([tab[0], tab[1], 0.42 + 0.45]);
        for (const d of [[-r[0], -r[1]], r, [side * t[0], side * t[1]]])
          circles.push([tab[0] + 0.62 * d[0], tab[1] + 0.62 * d[1], 0.26 + 0.45]);
      }
    }
    // the west side: Andrea's three editor umbrellas and the tables/chairs under them
    for (const [wx, wz] of [[3382.93, -570.255], [3382.661, -565.376], [3386.019, -574.933]]) {
      const dx = wx - 3389.8, dz = wz + 568.6, rlen = Math.hypot(dx, dz);
      const r = [dx / rlen, dz / rlen], t = [-r[1], r[0]];
      circles.push([wx, wz, 0.22 + 0.45]);
      for (const side of [-1, 1]) {
        const tab = [wx + side * 0.72 * t[0], wz + side * 0.72 * t[1]];
        circles.push([tab[0], tab[1], 0.42 + 0.45]);
        for (const d of [[-r[0], -r[1]], r, [side * t[0], side * t[1]]])
          circles.push([tab[0] + 0.62 * d[0], tab[1] + 0.62 * d[1], 0.26 + 0.45]);
      }
    }
    const collide = (x: number, z: number): [number, number] => {
      for (const [cx, cz, cr] of circles) {
        const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
        if (d > 0.001 && d < cr) { x = cx + dx / d * cr; z = cz + dz / d * cr; }
      }
      return [x, z];
    };
    for (let i = 0; i < 7; i++) {
      const bar = barAt(venue, i);
      const west = i >= 4;   // start on the table's own side of the fountain
      const a = new MuseBrain([[west ? 3376 : 3402, -558], [3404, -628]], 0);
      const b = new MuseBrain([[west ? 3376 : 3402, -579], [3404, -628]], 2);
      expect(a.startBar(venue, 0, 'sara', 5, i)).toBe(true);
      expect(b.startBar(venue, 1, 'lisanna', 5, i)).toBe(true);
      expect(a.barTable).toBe(i); expect(b.barTable).toBe(i);
      let satA = false, satB = false;
      for (let k = 0; k < 4000; k++) {
        a.step(0.1, null, null, collide, undefined, undefined,
          [{ id: 'sara', x: b.x, z: b.z, heading: b.heading, speed: b.speed }]);
        b.step(0.1, null, null, collide, undefined, undefined,
          [{ id: 'lisanna', x: a.x, z: a.z, heading: a.heading, speed: a.speed }]);
        if (a.barPhase === 'sit') { satA = true; expect([a.x, a.z]).toEqual(bar.chairs[0]); }
        if (b.barPhase === 'sit') { satB = true; expect([b.x, b.z]).toEqual(bar.chairs[1]); }
        if (satA && satB && a.mode === 'wander' && b.mode === 'wander') break;
      }
      expect(satA && satB, `table ${i} seated`).toBe(true);
      expect(a.mode, `table ${i} left`).toBe('wander');
      expect(b.mode, `table ${i} left`).toBe('wander');
    }
  });
  it('bar venues have an entry on open paving, one lane per seat, visited before the chairs', () => {
    for (const bar of NPC_BARS.filter((b) => b.via.length)) {
      const e0 = barEntry(bar, 0), e1 = barEntry(bar, 1);
      expect(Math.hypot(e0.x - bar.table[0], e0.z - bar.table[1])).toBeGreaterThan(2.4);   // Fontana's radial entry is closer: open paving, no planters
      expect(Math.hypot(e0.x - e1.x, e0.z - e1.z)).toBeGreaterThan(1.0);   // pair lanes, no convergence deadlock
    }
    const bar = NPC_BARS[1];   // Napoleone, Andrea's photo
    const a = new MuseBrain([[3442, -690], [3404, -628]], 0);
    a.startBar(bar, 0, 'sara', 20);
    const entry = barEntry(bar, 0);
    let nearEntry = Infinity;
    for (let i = 0; i < 2000 && a.barPhase !== 'sit'; i++) {
      a.step(0.1, null);
      nearEntry = Math.min(nearEntry, Math.hypot(a.x - entry.x, a.z - entry.z));
    }
    expect(nearEntry).toBeLessThan(1.4);   // staged through the entry, not straight across the planters
    expect(a.barPhase).toBe('sit');
  });
  it('watchdog: shuffling in a planter pocket without goal progress still escalates and escapes', () => {
    const b = new MuseBrain([[0, 0], [30, 0]], 0);
    b.command({ k: 'goto', place: { id: 'x', name: 'x', x: 30, z: 0, aliases: [] } }, { x: 0, z: 0 });
    b.x = 4.2; b.z = 0;
    // a U-shaped planter pocket opening west: east wall x=5 (z -3..3), side walls z=+-3 (x 3..5).
    // She can shuffle about inside it (movement!), so a watchdog that resets on any
    // movement never escalates: she must hop out, detour out, or give the goal up.
    const collide = (x: number, z: number, px: number, pz: number): [number, number] => {
      if (x > 4.8 && x < 5.8 && Math.abs(z) < 3.4) x = px < 5.3 ? 4.8 : 5.8;
      if (x > 2.8 && x < 5.2 && Math.abs(Math.abs(z) - 3) < 0.4) z = pz > 0 ? 2.6 : -2.6;
      return [x, z];
    };
    let escaped = false;
    for (let i = 0; i < 900; i++) {   // 90 s: far longer than Andrea watched them stuck
      b.step(0.1, null, null, collide, undefined, undefined,
        [{ id: 'sara', x: 4.2, z: 0.9, heading: 0, speed: 0 }]);   // her companion in the pocket too
      if (b.x < 2.6 || b.x > 6 || Math.abs(b.z) > 3.6 || b.mode !== 'goto') { escaped = true; break; }
    }
    expect(escaped).toBe(true);
  });
  it('bar route exhausted at the last foot point does not stall short of the table', () => {
    const bar = NPC_BARS[1];
    const a = new MuseBrain([[3420, -690], [3404, -628]], 0);
    a.startBar(bar, 0, 'sara', 20);
    a.x = 3420; a.z = -690;
    // the foot graph only gets her to a point 1.2 m away; the line on to the chair is
    // not clear (planter furniture), so she must still walk the last leg, not freeze
    const wall = (x: number, z: number, px: number, pz: number): [number, number] =>
      Math.hypot(x - 3423, z + 695) < 1.2 ? [px, pz] : [x, z];
    const routeTo = () => [{ x: 3421.2, z: -690 }];
    let moved = 0;
    for (let i = 0; i < 600 && a.barPhase !== 'sit'; i++) {
      const ox = a.x, oz = a.z;
      a.step(0.1, null, null, wall, routeTo);
      moved += Math.hypot(a.x - ox, a.z - oz);
    }
    expect(moved).toBeGreaterThan(3);
    expect(a.barPhase).toBe('sit');
  });
});

describe('NPC fixes from the online tracks (bar rota, boarding, territory)', () => {
  it('bar rota: venue and pair rotate with the turn, seeded by the clock', () => {
    const venues = new Set<string>(), pairs = new Set<string>();
    const all = NPC_PERSONAS.map((p) => p.id);
    for (let turn = 0; turn < 55; turn++) {
      venues.add(barVenueForTurn(turn).id);
      pairs.add(barPairForTurn(turn, all)!.join('+'));
    }
    expect(venues.size).toBe(5);          // every venue comes round
    expect(pairs.size).toBe(55);          // every pair of the eleven comes round
    // sessions starting at different times start at different turns
    expect(barTurnSeed(0)).not.toBe(barTurnSeed(3600_000));
    expect(barVenueForTurn(barTurnSeed(0)).id).not.toBe(barVenueForTurn(barTurnSeed(170_000)).id);
    // a busy companion does not freeze the rota on the same pair
    const pair = barPairForTurn(0, ['elena', 'sara', 'lisanna']);
    expect(pair).not.toBeNull();
    expect(pair!.every((id) => ['elena', 'sara', 'lisanna'].includes(id))).toBe(true);
    expect(barPairForTurn(0, ['elena'])).toBeNull();
  });

  it('a bar outing that never arrives times out and frees the rota', () => {
    const b = new MuseBrain();
    b.startBar(NPC_BARS[1], 0, 'sara');
    // wedged: a collider that refuses every step
    const graphLoading = () => undefined;   // never arrives: the go phase just waits
    for (let t = 0; t < BAR_GO_TIMEOUT_S + 5 && b.mode === 'bar'; t += 0.5) b.step(0.5, null, null, undefined, graphLoading);
    expect(b.mode).toBe('wander');
    expect(b.bar).toBeNull(); expect(b.barPhase).toBeNull();
  });

  it('boarding wedged at the Cipollina exit detours to a clear point, then gives up cleanly', () => {
    // Elena's online spot: board-car from 3340,-644, standing still 14-16 s
    const route: [number, number][] = [[3340, -644], [3362, -646], [3404, -628]];
    const b = new MuseBrain(route, 0);
    b.command({ k: 'trip', vehicle: 'car' }, { x: 3404, z: -628 });
    const graphLoading = () => undefined;   // wedged in place, as at the dehors exit
    let sawDetourWalk = false;
    for (let t = 0; t < 40 && b.vehicle; t += 0.25) {
      b.step(0.25, null, null, (x, z) => [x, z], graphLoading);
      if (b.tripPhase === 'board' && t > 8) sawDetourWalk = true;
    }
    expect(sawDetourWalk).toBe(true);        // first still window: retry, not instant give-up
    expect(b.vehicle).toBeNull();            // second still window: trip given up, back to stroll
    expect(b.mode).toBe('wander');
    expect(Math.hypot(b.x - 3340, b.z + 644)).toBeLessThan(3);   // never teleported to the car
  });

  it('boarding total cap scales with the walk, and mounting only happens within reach', () => {
    expect(boardTimeoutS(10)).toBe(25);
    expect(boardTimeoutS(115)).toBeGreaterThan(50);   // Cipollina -> boat board, honest walk
    expect(boardTimeoutS(400)).toBeCloseTo(194.6, 1);             // helicopter pad cap
    // foot graph runs out 100 m from the boat: she walks the last leg, no 117 m jump
    const b = new MuseBrain([[3346, -643], [3404, -628]], 0);
    b.command({ k: 'trip', vehicle: 'boat' }, { x: 3404, z: -628 });
    const graphEndsHere = (x: number, z: number) => [{ x, z }];
    let maxJump = 0, px = b.x, pz = b.z, mountedAt = Infinity;
    for (let i = 0; i < 3000 && b.tripPhase !== 'ride'; i++) {
      b.step(0.1, null, null, undefined, graphEndsHere);
      maxJump = Math.max(maxJump, Math.hypot(b.x - px, b.z - pz)); px = b.x; pz = b.z;
      if (b.tripPhase === 'mount') mountedAt = Math.min(mountedAt, Math.hypot(b.x - NPC_TRIPS.boat.board[0], b.z - NPC_TRIPS.boat.board[1]));
    }
    expect(maxJump).toBeLessThan(1);                    // no teleport step
    expect(mountedAt).toBeLessThan(3);                  // got on beside the boat
    expect(b.tripPhase).toBe('ride');
  });

  it('strolls pass through Via Garibaldi, Via Porcile and Via Venti Settembre (Andrea: the track map showed them empty)', () => {
    // route points on the three old-town streets (foot-graph nodes, OSM names
    // Via Giuseppe Garibaldi / Via Vittorio Porcile / Via Venti Settembre):
    // a few companions each, so the streets see regular passages without
    // every stroll being forced through them
    const onStreet: Record<string, [number, number][]> = {
      'Via Garibaldi': [[3418, -680], [3293, -685], [3212, -687], [3264, -686], [3354, -683], [3386, -682]],
      'Via Porcile': [[3348, -712], [3413, -711]],
      'Via Venti Settembre': [[3276, -608], [3331, -595], [3231, -619], [3158, -610]],
    };
    for (const [street, points] of Object.entries(onStreet)) {
      const walkers = NPC_PERSONAS.filter((p) => p.route.some(([x, z]) =>
        points.some(([px, pz]) => Math.hypot(x - px, z - pz) < 3)));
      expect(walkers.length, street).toBeGreaterThanOrEqual(3);
      expect(walkers.length, street).toBeLessThan(NPC_PERSONAS.length);
    }
  });
  it('stroll territory reaches about 100 m further: north, west and south', () => {
    const all = [MUSE_WANDER, ...NPC_PERSONAS.map((p) => p.route)].flat();
    const statua = { x: 3404, z: -631 };
    const far = Math.max(...all.map(([x, z]) => Math.hypot(x - statua.x, z - statua.z)));
    expect(far).toBeGreaterThan(180);                   // was ~110 m (Partenope)
    expect(Math.min(...all.map(([, z]) => z))).toBeLessThanOrEqual(-810);   // north lungomare
    expect(Math.min(...all.map(([x]) => x))).toBeLessThanOrEqual(3210);    // west, Municipio
    expect(Math.max(...all.map(([, z]) => z))).toBeGreaterThanOrEqual(-535); // south, ferry side
    // the widened area (#311): Pegli south-west, Santa Teresa north, the
    // Battellieri towards the salt pans south, Via Roma west
    expect(Math.min(...all.map(([, z]) => z))).toBeLessThanOrEqual(-969);   // Santa Teresa
    expect(Math.max(...all.map(([, z]) => z))).toBeGreaterThanOrEqual(-221); // towards the salt pans
    expect(Math.min(...all.map(([x]) => x))).toBeLessThanOrEqual(3128);    // Via Roma
    expect(all.some(([x, z]) => Math.hypot(x - 3245, z + 335) < 5)).toBe(true);  // Piazza Pegli
    // spawns are distributed over the districts, not all at the statue
    const spawns = NPC_PERSONAS.map((p) => new MuseBrain(p.route, p.start));
    expect(new Set(spawns.map((b) => `${b.x},${b.z}`)).size).toBe(11);
    expect(Math.max(...spawns.map((b) => Math.hypot(b.x - statua.x, b.z - statua.z)))).toBeGreaterThan(250);
  });
});

describe('mission reservation (#313): the real companion walks over, no spawn', () => {
  it('eligible only in interruptible states, never while reserved', () => {
    const b = new MuseBrain([[0, 0], [20, 0]], 0);
    expect(b.missionEligible).toBe(true);                    // strolling
    b.mode = 'hunt'; expect(b.missionEligible).toBe(false);
    b.mode = 'follow'; expect(b.missionEligible).toBe(false);
    b.mode = 'passenger'; expect(b.missionEligible).toBe(false);
    b.mode = 'wander'; b.vehicle = 'car'; expect(b.missionEligible).toBe(false);
    b.vehicle = null; b.dead = true; expect(b.missionEligible).toBe(false);
    b.dead = false;
    expect(b.reserveMission('alice', 10, 0)).toBe('');
    expect(b.missionEligible).toBe(false);                   // already taken
    expect(b.reserveMission('bob', 0, 0)).toBeNull();        // second mission refused
    expect(b.reserveMission('alice', 12, 0)).toBe('');       // same owner: retarget
    expect(b.missionTarget).toEqual({ x: 12, z: 0 });
  });

  it('walks from where she is to the player, updating the target as they move', () => {
    const b = new MuseBrain([[0, 0], [60, 0]], 0);
    b.reserveMission('alice', 30, 0);
    const x0 = b.x;
    b.step(0.1, null);
    expect(b.x - x0).toBeLessThan(1);                        // walked, not teleported
    expect(b.mode).toBe('mission');
    for (let i = 0; i < 300 && Math.hypot(b.x - 30, b.z) > 1; i++) b.step(0.1, null);
    expect(Math.hypot(b.x - 30, b.z)).toBeLessThan(1);       // arrived in front
    // the player walks away: she follows the new spot
    b.missionTo(45, 10);
    for (let i = 0; i < 300 && Math.hypot(b.x - 45, b.z - 10) > 1; i++) b.step(0.1, null);
    expect(Math.hypot(b.x - 45, b.z - 10)).toBeLessThan(1);
    // released: stays where she is, resumes her routine, no vanishing
    const at = { x: b.x, z: b.z };
    expect(b.releaseMission('bob')).toBe(false);
    expect(b.releaseMission('alice')).toBe(true);
    expect(b.mode).toBe('wander');
    expect({ x: b.x, z: b.z }).toEqual(at);
  });

  it('interrupts a bar pair: she stands, her partner is freed, then she walks over', () => {
    const bar = NPC_BARS[3];   // Fontana, open paving
    const a = new MuseBrain([[3395, -610], [3404, -628]], 0);
    const b = new MuseBrain([[3402, -610], [3404, -628]], 0);
    a.startBar(bar, 0, 'sara', 600); b.startBar(bar, 1, 'lisanna', 600);
    for (let i = 0; i < 600 && !(a.barPhase === 'sit' && b.barPhase === 'sit'); i++) { a.step(0.1, null); b.step(0.1, null); }
    expect(a.sitting && b.sitting).toBe(true);
    const partner = a.reserveMission('alice', bar.table[0] + 20, bar.table[1]);
    expect(partner).toBe('sara');
    b.leaveBarPair();                                        // main.ts frees the partner
    for (let i = 0; i < 600 && Math.hypot(a.x - (bar.table[0] + 20), a.z - bar.table[1]) > 1.2; i++) { a.step(0.1, null); b.step(0.1, null); }
    expect(a.mode).toBe('mission');
    expect(Math.hypot(a.x - (bar.table[0] + 20), a.z - bar.table[1])).toBeLessThan(1.2);
    expect(b.sitting).toBe(false);                           // not left alone at the table
    expect(b.mode).toBe('wander');
  });

  it('a reserved companion cannot be stolen by chat, and retaliation frees her', () => {
    const b = new MuseBrain([[0, 0], [20, 0]], 0);
    b.reserveMission('alice', 10, 0);
    b.command({ k: 'follow' }, { x: 0, z: 0 });
    expect(b.mode).toBe('mission');
    expect(b.retaliate('self:bob', { x: 5, z: 0 })).toBe(true);
    expect(b.missionOwner).toBe('');
    expect(b.mode).toBe('hunt');
  });
});

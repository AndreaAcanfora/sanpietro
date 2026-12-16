import { describe, expect, it } from 'vitest';
import { MuseBrain, NPC_BARS, NPC_PERSONAS } from '../src/musenpc';
import { decodeNpc, decodeNpcs, encodeNpc, npcSnapshotEvery, NpcReplica } from '../src/npcnet';

describe('shared NPC state (#338)', () => {
  it('round-trips a walking companion', () => {
    const b = new MuseBrain(NPC_PERSONAS[0].route, 0, 0);
    b.x = 3404.25; b.z = -628.5; b.heading = 1.2; b.speed = 1.4; b.mode = 'wander'; b.hp = 75;
    const s = decodeNpc(encodeNpc(b))!;
    expect(s.x).toBeCloseTo(3404.25); expect(s.z).toBeCloseTo(-628.5);
    expect(s.heading).toBeCloseTo(1.2); expect(s.speed).toBeCloseTo(1.4);
    expect(s.mode).toBe('wander'); expect(s.hp).toBe(75); expect(s.dead).toBe(false);
    expect(s.vehicle).toBeNull(); expect(s.bar).toBeNull(); expect(s.prey).toBe('');
  });

  it('round-trips driving, bar seating, mitra hunt and mission reservation', () => {
    const b = new MuseBrain(NPC_PERSONAS[1].route, 0, 1);
    b.mode = 'trip'; b.vehicle = 'car'; b.tripPhase = 'ride';
    b.vehicleX = 3450; b.vehicleZ = -700; b.vehicleHeading = -0.5; b.vehicleSpeed = 6.5;
    b.vehicleSteer = 0.2; b.vehicleBrake = 0.8; b.vehicleDecel = 4; b.speed = 6.5;
    let s = decodeNpc(encodeNpc(b))!;
    expect(s.vehicle).toBe('car'); expect(s.tripPhase).toBe('ride');
    expect(s.vehicleX).toBe(3450); expect(s.vehicleSpeed).toBeCloseTo(6.5); expect(s.vehicleBrake).toBeCloseTo(0.8);

    b.vehicle = null; b.tripPhase = null; b.mode = 'bar';
    b.bar = NPC_BARS[1]; b.barSeat = 1; b.barPhase = 'sit'; b.barPartner = 'lisanna'; b.barSeq = 7;
    s = decodeNpc(encodeNpc(b))!;
    expect(s.bar).toBe('napoleone'); expect(s.barSeat).toBe(1); expect(s.barPhase).toBe('sit');
    // a multi-table venue carries which table (#356), and the replica sits there
    b.bar = NPC_BARS[3]; b.barTable = 2; b.barSeat = 0;
    s = decodeNpc(encodeNpc(b))!;
    expect(s.bar).toBe('fontana'); expect(s.barTable).toBe(2);
    const guest = new MuseBrain(NPC_PERSONAS[1].route, 5, 1);
    new NpcReplica(guest).apply(s, true);
    expect(guest.barTable).toBe(2);
    expect(guest.bar!.table).toEqual(NPC_BARS[3].tables![2].table);
    expect(s.barPartner).toBe('lisanna'); expect(s.barSeq).toBe(7);

    b.mode = 'hunt'; b.mitra = true; b.prey = 'self:abc123';
    b.missionOwner = 'def456'; b.missionTarget = { x: 3400, z: -630 };
    s = decodeNpc(encodeNpc(b))!;
    expect(s.mitra).toBe(true); expect(s.prey).toBe('self:abc123');
    expect(s.missionOwner).toBe('def456'); expect(s.missionTarget).toEqual({ x: 3400, z: -630 });
  });

  it('rejects garbage and clamps hostile fields', () => {
    expect(decodeNpc(null)).toBeNull();
    expect(decodeNpc([1, 2])).toBeNull();
    expect(decodeNpcs('nope')).toBeNull();
    const s = decodeNpc([1e9, 'x', 999, 9999, 99, 9999, 2, 0, 0, 0, 99, -5])!;
    expect(s.x).toBe(0); expect(s.z).toBe(0); expect(s.speed).toBe(0);
    expect(s.mode).toBe('wander'); expect(s.hp).toBe(100); expect(s.dead).toBe(false);
    expect(s.emote).toBeNull(); expect(s.emoteSeq).toBe(0);
  });

  it('a whole snapshot is one entry per companion, in persona order', () => {
    const brains = NPC_PERSONAS.map((p, i) => new MuseBrain(p.route, p.start, i));
    const list = decodeNpcs(brains.map(encodeNpc))!;
    expect(list).toHaveLength(NPC_PERSONAS.length);
    expect(list.every(Boolean)).toBe(true);
    expect(list[0]!.x).toBeCloseTo(brains[0].x);
  });

  it('replica: discrete state at once, positions ease, teleports snap', () => {
    const host = new MuseBrain(NPC_PERSONAS[0].route, 0, 0);
    host.x = 3400; host.z = -630; host.speed = 1.4;
    const guest = new MuseBrain(NPC_PERSONAS[0].route, 5, 0);
    const replica = new NpcReplica(guest);
    replica.apply(decodeNpc(encodeNpc(host))!, true);       // late join: exact place at once
    expect(guest.x).toBe(3400); expect(guest.z).toBe(-630);

    host.x = 3402; host.mode = 'bar'; host.bar = NPC_BARS[0]; host.barPhase = 'sit'; host.barSeat = 0;
    replica.apply(decodeNpc(encodeNpc(host))!);
    expect(guest.mode).toBe('bar'); expect(guest.barPhase).toBe('sit');   // discrete: immediate
    expect(guest.x).toBe(3400);                                            // position: eases
    for (let i = 0; i < 60; i++) replica.frame(1 / 60);
    expect(guest.x).toBeCloseTo(3402, 1);

    host.x = 2600; host.z = 4300;                                          // teleport command
    replica.apply(decodeNpc(encodeNpc(host))!);
    expect(guest.x).toBe(2600); expect(guest.z).toBe(4300);                // snapped, no glide
  });

  it('replica dead-reckons a walking companion between snapshots, capped', () => {
    const host = new MuseBrain(NPC_PERSONAS[0].route, 0, 0);
    host.x = 3400; host.z = -630; host.heading = Math.PI / 2; host.speed = 1.4; host.mode = 'wander';
    const guest = new MuseBrain(NPC_PERSONAS[0].route, 5, 0);
    const replica = new NpcReplica(guest);
    replica.apply(decodeNpc(encodeNpc(host))!, true);
    for (let i = 0; i < 30; i++) replica.frame(1 / 60);   // 0.5 s, no new snapshot
    expect(guest.x).toBeLessThan(3400 - 0.4);              // kept walking west, not frozen
    const x1 = guest.x;
    for (let i = 0; i < 120; i++) replica.frame(1 / 60);  // 2 s more: reckoning capped
    expect(x1 - guest.x).toBeLessThan(0.5);
  });

  it('snapshot rate adapts: combat/driving tight, still town lazy', () => {
    const still = [{ speed: 0, dead: false, mode: 'stop' as const, vehicle: null, tripPhase: null }];
    const walk = [{ speed: 1.4, dead: false, mode: 'wander' as const, vehicle: null, tripPhase: null }];
    const drive = [{ speed: 7, dead: false, mode: 'trip' as const, vehicle: 'car' as const, tripPhase: 'ride' as const }];
    expect(npcSnapshotEvery(still, 10)).toBe(1);
    expect(npcSnapshotEvery(walk, 10)).toBe(0.2);
    expect(npcSnapshotEvery(walk, 500)).toBe(0.8);
    expect(npcSnapshotEvery(drive, 10)).toBe(0.12);
    expect(npcSnapshotEvery(drive, 500)).toBe(0.25);
  });

  it('snapshot size stays compact for eleven companions', () => {
    const brains = NPC_PERSONAS.map((p, i) => { const b = new MuseBrain(p.route, p.start, i); b.speed = 1.4; return b; });
    const bytes = JSON.stringify({ t: 'npcs', host: 'abcd1234', list: brains.map(encodeNpc) }).length;
    expect(bytes).toBeLessThan(1600);          // ~5 Hz walking near: under 8 KB/s per client
  });
});

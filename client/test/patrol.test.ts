import { describe, expect, it } from 'vitest';
import { MuseBrain } from '../src/musenpc';
import { ARREST_RESPAWN, BARRACKS, Patrol, patrolLoop, PATROL_ANCHORS, type PatrolPlayer } from '../src/patrol';
import { decodePatrol, encodePatrol } from '../src/npcnet';

const player = (over: Partial<PatrolPlayer> = {}): PatrolPlayer => ({
  id: 'p1', name: 'Andrea', x: 3324, y: 0, z: -1112, armed: true, peace: false,
  dead: false, inVehicle: false, vehicleSpeed: 0, speed: 0, ...over,
});
const los = () => true;
function onDuty() {
  const brain = new MuseBrain(PATROL_ANCHORS.map((a) => a.at), 1);
  const patrol = new Patrol(brain);
  patrol.update(0.1, [], los, false);          // first frame: starts the giro
  brain.mode = 'trip'; brain.tripPhase = 'ride';
  brain.x = brain.vehicleX; brain.z = brain.vehicleZ; brain.vehicleHeading = 0; // nose north
  return { brain, patrol };
}

describe('carabinieri patrol (#349)', () => {
  it('loop goes walls to Pegli and back, turning round at both ends', () => {
    const loop = patrolLoop();
    expect(loop[0]).toEqual(PATROL_ANCHORS[0].at);
    expect(loop).toContainEqual(PATROL_ANCHORS.at(-1)!.at);
    expect(loop.at(-1)).toEqual(PATROL_ANCHORS[0].at);
    expect(loop.length).toBe(PATROL_ANCHORS.length * 2 - 1);
    expect(PATROL_ANCHORS.map((a) => a.name).join()).toMatch(/mura.*Carabinieri.*Porta Leone.*Cavour.*Battellieri.*Pegli/);
  });

  it('arrest respawn is on the street in front of the barracks, not indoors', () => {
    // the station outline's east wall reaches x≈3314.8 at this z (collide
    // chunk 3_1); its own coordinates 3313.9,-1087.4 are inside the building
    expect(ARREST_RESPAWN.x).toBeGreaterThan(3314.8 + 5);
    // on the Viale Salvo D'Acquisto centreline (nav segment
    // 3323.5,-1082.9 → 3324.7,-1100.7), in front of the station
    expect(Math.abs(ARREST_RESPAWN.x - 3323.8)).toBeLessThan(1.5);
    expect(ARREST_RESPAWN.z).toBeCloseTo(-1087.4, 0);
    expect(ARREST_RESPAWN.yaw).toBeCloseTo(Math.PI / 2);   // facing the station, west
    // the patrol itself is restored on the same street, nose north
    expect([BARRACKS.x, BARRACKS.z]).toEqual([ARREST_RESPAWN.x, ARREST_RESPAWN.z]);
    expect(BARRACKS.yaw).toBe(0);
  });

  it('sees only armed, non-peaceful players in front, in range, in sight', () => {
    const { patrol } = onDuty();
    expect(patrol.sees(player(), los)).toBe(true);                       // 20 m ahead
    expect(patrol.sees(player({ peace: true }), los)).toBe(false);
    expect(patrol.sees(player({ armed: false }), los)).toBe(false);
    expect(patrol.sees(player({ dead: true }), los)).toBe(false);
    expect(patrol.sees(player({ z: -1072 }), los)).toBe(false);          // behind him
    expect(patrol.sees(player({ z: -1150 }), los)).toBe(false);          // too far
    expect(patrol.sees(player(), () => false)).toBe(false);              // through a wall
  });

  it('stops, gets out, chases and arrests on contact', () => {
    const { brain, patrol } = onDuty();
    const arrested: string[] = [];
    patrol.onArrest = (id) => arrested.push(id);
    patrol.update(0.1, [player()], los, true);
    expect(patrol.state).toBe('stop');
    expect(patrol.sayText).toMatch(/Fermo! Carabinieri/);
    brain.tripPhase = null; brain.mode = 'stop';                          // out of the car
    patrol.update(0.1, [player()], los, true);
    expect(patrol.state).toBe('chase');
    brain.x = 3324; brain.z = -1111;                                      // contact
    patrol.update(0.1, [player({ speed: 3 })], los, true);
    expect(arrested).toEqual(['p1']);
    expect(patrol.arrestSeq).toBe(1);
    expect(patrol.state).toBe('return');
  });

  it('desists when the weapon goes away and the player stands still', () => {
    const { brain, patrol } = onDuty();
    patrol.update(0.1, [player()], los, true);
    brain.tripPhase = null; brain.mode = 'stop';
    patrol.update(0.1, [player()], los, true);
    patrol.update(0.1, [player({ peace: true, armed: false, speed: 0 })], los, true);
    expect(patrol.state).toBe('return');
    expect(patrol.arrestSeq).toBe(0);
  });

  it('does not arrest a moving vehicle, arrests it once stopped', () => {
    const { brain, patrol } = onDuty();
    patrol.update(0.1, [player({ inVehicle: true, vehicleSpeed: 8, speed: 8 })], los, true);
    brain.tripPhase = null; brain.mode = 'stop';
    patrol.update(0.1, [player({ inVehicle: true, vehicleSpeed: 8, speed: 8 })], los, true);
    brain.x = 3324; brain.z = -1111;
    patrol.update(0.1, [player({ inVehicle: true, vehicleSpeed: 8, speed: 8 })], los, true);
    expect(patrol.arrestSeq).toBe(0);
    patrol.update(0.1, [player({ inVehicle: true, vehicleSpeed: 0, speed: 0 })], los, true);
    expect(patrol.arrestSeq).toBe(1);
  });

  it('gives up a chase that gets too far away', () => {
    const { brain, patrol } = onDuty();
    patrol.update(0.1, [player()], los, true);
    brain.tripPhase = null; brain.mode = 'stop';
    patrol.update(0.1, [player()], los, true);
    patrol.update(0.1, [player({ x: 3400, z: -900, speed: 6 })], los, true);
    expect(patrol.state).toBe('return');
  });

  it('shot at, he fights back with the mitra like a companion', () => {
    const { brain, patrol } = onDuty();
    expect(patrol.shotAt('p1', { x: 3324, z: -1112 })).toBe(true);
    expect(patrol.state).toBe('fight');
    expect(brain.mitra).toBe(true);
    brain.mode = 'stop';                                                  // shooter gone/peaceful
    patrol.update(0.1, [], los, true);
    expect(patrol.state).toBe('return');
  });

  it('restores at the barracks after death, only when nobody watches', () => {
    const { brain, patrol } = onDuty();
    brain.hurt(1000);
    expect(brain.dead).toBe(true);
    for (let i = 0; i < 600; i++) patrol.update(0.1, [], los, true);      // watched: stays down
    expect(brain.dead).toBe(true);
    for (let i = 0; i < 600 && brain.dead; i++) patrol.update(0.1, [], los, false);
    expect(brain.dead).toBe(false);
    expect([brain.vehicleX, brain.vehicleZ]).toEqual([BARRACKS.x, BARRACKS.z]);
    expect(patrol.state).toBe('patrol');
  });

  it('snapshot carries state, arrest and speech for the other clients', () => {
    const { brain, patrol } = onDuty();
    patrol.arrestSeq = 3; patrol.arrestTarget = 'p1';
    patrol.saySeq = 7; patrol.sayText = 'Fermo! Carabinieri!';
    const wire = encodePatrol(brain, { state: patrol.state, target: patrol.target,
      arrestSeq: patrol.arrestSeq, arrestTarget: patrol.arrestTarget,
      saySeq: patrol.saySeq, sayText: patrol.sayText });
    const back = decodePatrol(JSON.parse(JSON.stringify(wire)));
    expect(back?.patrol).toEqual({ state: 'patrol', target: '', arrestSeq: 3,
      arrestTarget: 'p1', saySeq: 7, sayText: 'Fermo! Carabinieri!' });
    expect(back?.npc.vehicle).toBe('car');
  });
});

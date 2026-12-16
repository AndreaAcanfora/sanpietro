import { describe, expect, it } from 'vitest';
import { HELI_HOME, heliBoardBlock, heliOrphaned, heliWhenPilotLeaves, type HeliShared } from './helisave';

const flying: HeliShared = { x: 3263.44, y: 39.32, z: -266.74, yaw: 4.899, pitch: 0, roll: 0, rotor: 1, landed: false, pilot: 'pilot1' };
const parkedElsewhere: HeliShared = { x: 100, y: 5.55, z: 200, yaw: 1.2, pitch: 0, roll: 0, rotor: 0, landed: true, pilot: 'pilot1' };

describe('helicopter left without a pilot', () => {
  it('pilot disconnects mid-flight: back to the helipad, landed, rotor off', () => {
    expect(heliWhenPilotLeaves(flying, 'pilot1')).toEqual(HELI_HOME);
    expect(HELI_HOME).toEqual({ x: 3796, y: 2.95, z: -835, yaw: -0.72, pitch: 0, roll: 0, rotor: 0, landed: true, pilot: null });
  });

  it('pilot disconnects landed: stays where it was parked, pilot cleared', () => {
    expect(heliWhenPilotLeaves(parkedElsewhere, 'pilot1')).toEqual({ ...parkedElsewhere, pilot: null });
  });

  it('somebody else disconnects: nothing changes', () => {
    expect(heliWhenPilotLeaves(flying, 'other')).toBeUndefined();
    expect(heliWhenPilotLeaves({ ...flying, pilot: null }, 'pilot1')).toBeUndefined();
    expect(heliWhenPilotLeaves(undefined, 'pilot1')).toBeUndefined();
  });

  it('orphan in the saved state, pilot offline and airborne: back to the helipad', () => {
    expect(heliOrphaned(flying, new Set(['someone', 'else']))).toEqual(HELI_HOME);
    expect(heliOrphaned(flying, new Set())).toEqual(HELI_HOME);
  });

  it('pilot still online (hibernated socket included): keeps flying', () => {
    expect(heliOrphaned(flying, new Set(['pilot1']))).toBeUndefined();
    expect(heliOrphaned(parkedElsewhere, new Set())).toBeUndefined();   // landed: left where it is
    expect(heliOrphaned({ ...flying, pilot: null }, new Set())).toBeUndefined();
    expect(heliOrphaned(undefined, new Set())).toBeUndefined();
  });
});

describe('taking the shared helicopter', () => {
  it('parked and free: takeable; another pilot at the controls: occupied', () => {
    expect(heliBoardBlock({ ...parkedElsewhere, pilot: null }, 'me')).toBeNull();
    expect(heliBoardBlock(parkedElsewhere, 'me')).toBe('occupied');
    expect(heliBoardBlock(flying, 'me')).toBe('occupied');
    expect(heliBoardBlock(undefined, 'me')).toBeNull();
  });
  it('our own stale share never blocks us', () => {
    expect(heliBoardBlock(flying, 'pilot1')).toBeNull();
    expect(heliBoardBlock(parkedElsewhere, 'pilot1')).toBeNull();
  });
  it('airborne with nobody flying it blocks only while really up in the air', () => {
    const orphan = { ...flying, pilot: null };
    expect(heliBoardBlock(orphan, 'me', 2.4)).toBe('airborne');
    // resting on the pad but the landed flag never caught up: still takeable
    expect(heliBoardBlock({ ...orphan, y: 2.95 }, 'me', 2.4)).toBeNull();
  });
});

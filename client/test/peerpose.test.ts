import { describe, expect, it } from 'vitest';
import { peerPose, type PlayerInfo } from '../src/sync';

const known: PlayerInfo = { id: 'a1', name: 'Gino', ride: { id: 'car_3', seat: 2 }, peace: true };

describe('peerPose', () => {
  it('keeps what a player says about themselves and takes the seat and peace from the server', () => {
    const p = peerPose({ x: 1, y: 2, z: 3, h: 0.5, s: 1, ts: 900.4, c: 'pescatore', m: 0, e: 2, q: 5, peace: false, ride: { id: 'x', seat: 1 } }, known)!;
    expect(p).toMatchObject({ x: 1, y: 2, z: 3, h: 0.5, s: 1, ts: 900, c: 'pescatore', m: 0, e: 2, q: 5, peace: true, ride: { id: 'car_3', seat: 2 } });
  });
  it('refuses nonsense, unknown players and poses without a clock', () => {
    expect(peerPose({ x: 1e9, y: 0, z: 0, h: 0, s: 0, ts: 1 }, known)).toBeUndefined();
    expect(peerPose({ x: 1, y: 0, z: 0, h: 0, s: 0, ts: 1 }, undefined)).toBeUndefined();
    expect(peerPose({ x: 1, y: 0, z: 0, h: 0, s: 0 }, known)).toBeUndefined();
  });
  it('cleans what it carries: a bad car or emote is dropped', () => {
    const p = peerPose({ x: 1, y: 0, z: 0, h: 0, s: 0, ts: 1, car: { id: 'BAD ID' }, e: 99, m: 7, carry: { x: 1, y: 1, z: 1, yaw: 0, asset: '../x' } }, known)!;
    expect(p.car).toBeUndefined(); expect(p.e).toBeUndefined(); expect(p.m).toBeUndefined();
    expect(p.carry).toMatchObject({ x: 1, asset: undefined });
  });
});

import { describe, expect, it } from 'vitest';
import { addressedToMuse, MuseBrain, parseMuseCommand } from '../src/musenpc';
describe('Muse NPC commands', () => {
  it('recognises being addressed', () => {
    expect(addressedToMuse('Muse seguimi')).toBe('seguimi');
    expect(addressedToMuse('@muse, vai al faro')).toBe('vai al faro');
    expect(addressedToMuse('Lisanna seguimi')).toBe('seguimi');
    expect(addressedToMuse('ciao a tutti')).toBeNull();
  });
  it('parses Italian commands', () => {
    expect(parseMuseCommand('seguimi').k).toBe('follow');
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
    expect(parseMuseCommand('lascia stare')).toEqual({ k: 'stop' });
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
  it('hunts a prey and stops on command', () => {
    const b = new MuseBrain();
    b.command({ k: 'hunt', target: 'roy' }, { x: 0, z: 0 });
    for (let i = 0; i < 300; i++) b.step(0.1, null, { x: 3444, z: -628 });
    expect(b.mode).toBe('hunt');
    expect(b.speed).toBe(0);   // in shooting range, facing the prey
    b.command({ k: 'stop' }, { x: 0, z: 0 });
    expect(b.mode).toBe('stop'); expect(b.prey).toBe('');
  });
});

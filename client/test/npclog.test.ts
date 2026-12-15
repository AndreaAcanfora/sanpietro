import { describe, expect, it } from 'vitest';
import { cleanNpcSamples, npcActivityOf, npcObjectiveOf, npcSample, type NpcBrainFields } from '../src/npclog';

const fields = (over: Partial<NpcBrainFields> = {}): NpcBrainFields => ({
  x: 3400, z: -650, heading: 0, speed: 1.4, mode: 'wander', emote: null, hp: 100,
  dead: false, knock: false, fly: false, alt: 0, vehicle: null, tripPhase: null,
  bar: null, barPhase: null, barSeat: 0, barPartner: null, target: null, wp: 3, ...over,
});

describe('npc telemetry (npclog)', () => {
  it('names the activity, most specific state first', () => {
    expect(npcActivityOf(fields())).toBe('stroll');
    expect(npcActivityOf(fields({ speed: 0 }))).toBe('pause');
    expect(npcActivityOf(fields({ mode: 'bar', bar: 'cipollina', barPhase: 'go' }))).toBe('bar-go');
    expect(npcActivityOf(fields({ mode: 'bar', bar: 'cipollina', barPhase: 'sit', speed: 0 }))).toBe('bar-sit');
    expect(npcActivityOf(fields({ mode: 'trip', vehicle: 'scooter', tripPhase: 'board' }))).toBe('board-scooter');
    expect(npcActivityOf(fields({ mode: 'trip', vehicle: 'car', tripPhase: 'ride', speed: 9 }))).toBe('drive-car');
    expect(npcActivityOf(fields({ knock: true }))).toBe('down');
    expect(npcActivityOf(fields({ dead: true, knock: true }))).toBe('dead');
  });

  it('never names a hunt prey or a followed player in the objective', () => {
    expect(npcObjectiveOf(fields({ mode: 'hunt' }))).toBe('hunt');
    expect(npcObjectiveOf(fields({ mode: 'bar', bar: 'fontana', barPhase: 'go' }))).toBe('bar:fontana:go');
    expect(npcObjectiveOf(fields())).toBe('wander:wp3');
  });

  it('cleans a batch: known companions only, labels recomputed, junk refused', () => {
    const good = [npcSample('lisanna', 2, fields()), npcSample('sara', 2, fields({ mode: 'bar', bar: 'napoleone', barPhase: 'sit', barPartner: 'lisanna', speed: 0 }))];
    const cleaned = cleanNpcSamples(JSON.parse(JSON.stringify(good)));
    expect(cleaned).toHaveLength(2);
    expect(cleaned?.[1]).toMatchObject({ id: 'sara', activity: 'bar-sit', objective: 'bar:napoleone:sit' });

    // a client cannot invent an activity, a companion, or smuggle text through
    const forged = [{ ...good[0], activity: 'Andrea was here', objective: 'player:Andrea' }];
    expect(cleanNpcSamples(forged)?.[0]).toMatchObject({ activity: 'stroll', objective: 'wander:wp3' });
    expect(cleanNpcSamples([{ ...good[0], id: 'paolino' }])).toBeNull();
    expect(cleanNpcSamples([good[0], good[0]])).toBeNull();          // same companion twice
    expect(cleanNpcSamples([{ ...good[0], x: 1e9 }])).toBeNull();     // off the island
    expect(cleanNpcSamples([{ ...good[0], mode: 'teleport' }])).toBeNull();
    expect(cleanNpcSamples('nope')).toBeNull();
    expect(cleanNpcSamples([])).toBeNull();
  });
});

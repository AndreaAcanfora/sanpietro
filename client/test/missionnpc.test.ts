import { describe, expect, it } from 'vitest';
import { cleanMissionNpc, MISSION_LEASE_MS, MissionNpcBook } from '../src/missionnpc';

describe('mission companion reservations (#313)', () => {
  it('checks the client message field by field', () => {
    expect(cleanMissionNpc({ npc: 'lisanna', act: 'reserve', mission: 'volo' }))
      .toEqual({ npc: 'lisanna', act: 'reserve', mission: 'volo' });
    expect(cleanMissionNpc({ npc: 'Lisanna!', act: 'reserve', mission: 'volo' })).toBeNull();
    expect(cleanMissionNpc({ npc: 'lisanna', act: 'steal', mission: 'volo' })).toBeNull();
    expect(cleanMissionNpc({ npc: 'lisanna', act: 'reserve' })).toBeNull();
    expect(cleanMissionNpc(null)).toBeNull();
  });

  it('the same companion cannot be reserved by two players or two missions', () => {
    const book = new MissionNpcBook();
    expect(book.reserve(null, 'lisanna', 'alice', 'volo', 0)).toBe(true);
    expect(book.reserve(null, 'lisanna', 'bob', 'pacco', 1000)).toBe(false);   // taken
    expect(book.reserve(null, 'lisanna', 'alice', 'volo', 2000)).toBe(true);   // renewal
    // one companion per player: alice cannot also hold Sara
    expect(book.reserve(null, 'sara', 'alice', 'pacco', 3000)).toBe(false);
    expect(book.reserve(null, 'sara', 'bob', 'pacco', 3000)).toBe(true);
    // a private room is its own island
    expect(book.reserve('ROOM1', 'lisanna', 'bob', 'volo', 3000)).toBe(true);
    // only the owner releases
    expect(book.release(null, 'lisanna', 'bob', 4000)).toBe(false);
    expect(book.release(null, 'lisanna', 'alice', 4000)).toBe(true);
    expect(book.reserve(null, 'lisanna', 'bob', 'volo', 5000)).toBe(false);   // bob still holds Sara
    expect(book.release(null, 'sara', 'bob', 5000)).toBe(true);
    expect(book.reserve(null, 'lisanna', 'bob', 'volo', 5000)).toBe(true);
  });

  it('a lease expires unrenewed and ends when the owner disconnects', () => {
    const book = new MissionNpcBook();
    expect(book.reserve(null, 'elena', 'alice', 'volo', 0)).toBe(true);
    expect(book.reserve(null, 'elena', 'bob', 'volo', MISSION_LEASE_MS - 1)).toBe(false);
    expect(book.reserve(null, 'elena', 'bob', 'volo', MISSION_LEASE_MS + 1)).toBe(true);
    expect(book.leave('bob', MISSION_LEASE_MS + 2).map((r) => r.npc)).toEqual(['elena']);
    expect(book.list(null, MISSION_LEASE_MS + 3)).toEqual([]);
  });

  it('list tells a joining player who is already reserved', () => {
    const book = new MissionNpcBook();
    book.reserve(null, 'valeria', 'alice', 'pacco', 0);
    book.reserve('ROOM1', 'sara', 'bob', 'volo', 0);
    expect(book.list(null, 1000)).toEqual([{ npc: 'valeria', owner: 'alice', mission: 'pacco', room: null }]);
    expect(book.list('ROOM1', 1000)).toEqual([{ npc: 'sara', owner: 'bob', mission: 'volo', room: 'ROOM1' }]);
  });
});

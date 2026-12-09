import { describe, expect, it } from 'vitest';
import { cleanRoomCode, inviteUrl, newRoomCode, roomFromSearch, showRoomCode, syncUrlForRoom } from '../src/rooms';
import { cleanEmote } from '../src/sync';

describe('private server codes', () => {
  it('reads a code as typed, pasted or in an invite link', () => {
    expect(cleanRoomCode('ABCD-EFGH')).toBe('ABCDEFGH');
    expect(cleanRoomCode(' abcd efgh ')).toBe('ABCDEFGH');
    expect(cleanRoomCode('https://example.github.io/sanpietro/?room=ABCD-EFGH')).toBe('ABCDEFGH');
  });
  it('refuses look-alikes, short codes and junk', () => {
    expect(cleanRoomCode('ABCD-EFG')).toBeNull();
    expect(cleanRoomCode('ABCD-EFGI')).toBeNull();   // I is not in the alphabet
    expect(cleanRoomCode('')).toBeNull();
    expect(cleanRoomCode(null)).toBeNull();
  });
  it('makes codes from the alphabet, shown XXXX-XXXX', () => {
    let i = 0;
    const code = newRoomCode(() => (i++ % 31) / 31);
    expect(newRoomCode(() => 0.999999)).toBe('99999999');   // the last letter, never undefined
    expect(code).toHaveLength(8);
    expect(cleanRoomCode(code)).toBe(code);
    expect(showRoomCode(code)).toBe(`${code.slice(0, 4)}-${code.slice(4)}`);
  });
  it('the room in the address, the socket and the invite agree', () => {
    expect(roomFromSearch('?room=ABCD-EFGH')).toBe('ABCDEFGH');
    expect(roomFromSearch('')).toBeNull();
    expect(syncUrlForRoom('wss://sync.example/ws', 'ABCDEFGH')).toBe('wss://sync.example/ws?room=ABCDEFGH');
    expect(syncUrlForRoom('wss://sync.example/ws?room=ABCDEFGH', null)).toBe('wss://sync.example/ws');
    expect(inviteUrl('https://game.example/?admin=secret', 'ABCDEFGH')).toBe('https://game.example/?room=ABCD-EFGH');
    expect(inviteUrl('https://game.example/?room=ABCD-EFGH', null)).toBe('https://game.example/');
  });
});

describe('cleanEmote', () => {
  it('keeps a valid emote with its sequence', () => {
    expect(cleanEmote(1, 7)).toEqual({ e: 1, q: 7 });
    expect(cleanEmote(5, undefined)).toEqual({ e: 5, q: 0 });
  });
  it('drops invalid ids and a sequence alone', () => {
    expect(cleanEmote(0, 7)).toEqual({});
    expect(cleanEmote(6, 7)).toEqual({});
    expect(cleanEmote('wave', 7)).toEqual({});
    expect(cleanEmote(undefined, 7)).toEqual({});
    expect(cleanEmote(2, -1)).toEqual({ e: 2, q: 0 });
  });
});

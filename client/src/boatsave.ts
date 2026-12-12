/**
 * A boat left somewhere by a player, kept by the server for everybody, as cars are (car/steal.ts LeftCar): sent when the
 * boat has stopped after its skipper stepped off the helm, and when the page is hidden while driving; on connecting the
 * server sends them all (server/src/index.ts, kv 'boats'). id: the boat's name (main.ts: '<type>-<n>').
 */
export interface LeftBoat { id: string; x: number; z: number; yaw: number }

const fin = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
/** a left boat from the network, only its known fields, checked (the server and the game both use it) */
export function cleanBoat(b: unknown): LeftBoat | undefined {
  if (!b || typeof b !== 'object') return undefined;
  const o = b as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[a-z]{1,16}-\d{1,3}$/.test(o.id)) return undefined;
  if (!fin(o.x, 30000) || !fin(o.z, 30000) || !fin(o.yaw, 1000)) return undefined;
  return { id: o.id, x: o.x, z: o.z, yaw: o.yaw };
}

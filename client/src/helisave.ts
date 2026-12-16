/** shared helicopter state, kept by server kv 'heli' */
export interface HeliShared { x:number;y:number;z:number;yaw:number;pitch:number;roll:number;rotor:number;landed:boolean;pilot?:string|null }
export function cleanHeli(v:unknown):HeliShared|undefined{ if(!v||typeof v!=='object')return undefined; const o=v as Record<string,unknown>; const f=(k:string,l:number)=>typeof o[k]==='number'&&Number.isFinite(o[k])&&Math.abs(o[k] as number)<=l; if(!f('x',30000)||!f('y',2000)||!f('z',30000)||!f('yaw',1000)||!f('pitch',2)||!f('roll',2)||!f('rotor',2))return undefined; return {x:o.x as number,y:o.y as number,z:o.z as number,yaw:o.yaw as number,pitch:o.pitch as number,roll:o.roll as number,rotor:Math.max(0,Math.min(1,o.rotor as number)),landed:!!o.landed,pilot:typeof o.pilot==='string'?o.pilot.slice(0,32):null}; }

/** parked on the dam helipad (helicopter.ts HELIPAD: x 3796, z -835, pad y 2.4, yaw -0.72; the state sits 0.55 above the pad) */
export const HELI_HOME: HeliShared = { x: 3796, y: 2.95, z: -835, yaw: -0.72, pitch: 0, roll: 0, rotor: 0, landed: true, pilot: null };

/**
 * The pilot is gone (disconnected): airborne, the helicopter goes back to the helipad instead of
 * hanging in the sky forever (clients apply the shared state with no gravity); landed, it stays
 * where it was parked and only the pilot is cleared. Undefined: nothing to change.
 */
export function heliWhenPilotLeaves(h: HeliShared | undefined, leftId: string): HeliShared | undefined {
  if (!h || !h.pilot || h.pilot !== leftId) return undefined;
  return h.landed ? { ...h, pilot: null } : { ...HELI_HOME };
}

/**
 * An orphan found in the saved state (pilot disconnected while the server was down, or an older
 * server that never reset it): airborne with nobody online at the controls, it goes home.
 * A pilot still connected — hibernated sockets included — keeps flying. Undefined: no change.
 */
export function heliOrphaned(h: HeliShared | undefined, onlineIds: ReadonlySet<string>): HeliShared | undefined {
  if (!h || !h.pilot || h.landed || onlineIds.has(h.pilot)) return undefined;
  return { ...HELI_HOME };
}

/**
 * Why this player cannot take the helicopter right now, from the shared state:
 * 'occupied' another pilot is at the controls, 'airborne' it is not landed (and nobody
 * named is flying it — e.g. a stale saved state), null it can be taken. A pilot id
 * equal to our own is our own stale share, never a block.
 */
export function heliBoardBlock(h: HeliShared | undefined, ownId?: string, groundY = -Infinity): 'occupied' | 'airborne' | null {
  if (!h) return null;
  if (h.pilot && h.pilot !== ownId) return 'occupied';
  // not landed but resting on the surface with nobody at the controls (stale saved
  // state): it must stay takeable, or nobody could ever take it again
  if (!h.landed && h.pilot !== ownId && h.y - (groundY + 0.55) > 0.4) return 'airborne';
  return null;
}

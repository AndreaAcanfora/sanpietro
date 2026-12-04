/**
 * Objects that join end to end (railings): when one is carried or placed close to another, its end goes onto the
 * other's end, and if it points almost the same way it lines up with it.
 */
export interface Pose2 { x: number; z: number; yaw: number }

/** joinable assets: length of the piece along its local +x (from the post at 0 to the end) */
export const LINKS: Record<string, number> = { railing_segment: 2.4 };

const NEAR = 0.8;                         // metres: ends closer than this join
const ALIGN = (20 * Math.PI) / 180;       // directions closer than this line up

function ends(p: Pose2, len: number): [number, number][] {
  return [[p.x, p.z], [p.x + Math.cos(p.yaw) * len, p.z - Math.sin(p.yaw) * len]];
}

/** the pose of `asset` at `p` joined to the nearest end of `others` (same asset), or p itself */
export function snapPose(asset: string, p: Pose2, others: Pose2[]): Pose2 {
  const len = LINKS[asset];
  if (!len || !others.length) return p;
  let best: { d: number; i: number; o: Pose2; j: number } | undefined;
  const mine = ends(p, len);
  for (const o of others) {
    const theirs = ends(o, len);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      if (i === j) continue;              // start onto an end, or end onto a start: they continue each other
      const d = Math.hypot(mine[i][0] - theirs[j][0], mine[i][1] - theirs[j][1]);
      if (d < NEAR && (!best || d < best.d)) best = { d, i, o, j };
    }
  }
  if (!best) return p;
  let yaw = p.yaw;
  const diff = Math.atan2(Math.sin(yaw - best.o.yaw), Math.cos(yaw - best.o.yaw));
  if (Math.abs(diff) < ALIGN) yaw = best.o.yaw;
  const target = ends(best.o, len)[best.j];
  // where my end i is with the new yaw, relative to my post
  const off = best.i === 0 ? [0, 0] : [Math.cos(yaw) * len, -Math.sin(yaw) * len];
  return { x: target[0] - off[0], z: target[1] - off[1], yaw };
}

import { describe, expect, it } from 'vitest';
import { ABSENT_S, BERTHS, CYCLE_S, DOCK_S, FADE_FAR_M, HARBOUR_MOUTH, LEG_S, ROUTE_LEN, ferryPoseAt } from '../src/ferry/loop';
import { berth } from '../src/ferry';

describe('the ferry loop (#363)', () => {
  it('two berths, same heading, ramp tip on the north plate', () => {
    expect(BERTHS[0]).toEqual(berth());
    expect(BERTHS[1].yaw).toBeCloseTo(BERTHS[0].yaw);
    const tipX = BERTHS[1].x + Math.sin(BERTHS[1].yaw) * (38.525 + 6.3);
    const tipZ = BERTHS[1].z + Math.cos(BERTHS[1].yaw) * (38.525 + 6.3);
    expect(tipX).toBeCloseTo(3458.38, 1);   // plate rotated in line, ship berthed close to the lateral pier (2026-12-18)
    expect(tipZ).toBeCloseTo(-644.54, 1);
    // the hulls do not overlap: centres a pier apart
    expect(Math.hypot(BERTHS[1].x - BERTHS[0].x, BERTHS[1].z - BERTHS[0].z)).toBeGreaterThan(45);
  });

  it('docked 6 minutes with the ramp down, away 20, alternating berths', () => {
    for (const leg of [0, 1]) {
      const docked = ferryPoseAt(leg * LEG_S + 120);
      expect(docked.phase).toBe('docked');
      expect(docked.rampUp).toBe(0);
      expect(docked.x).toBeCloseTo(BERTHS[leg].x);
      expect(docked.z).toBeCloseTo(BERTHS[leg].z);
      // ramp lowers at once on arrival and is up before she casts off
      expect(ferryPoseAt(leg * LEG_S + 2).rampUp).toBeGreaterThan(0.8);
      expect(ferryPoseAt(leg * LEG_S + 25).rampUp).toBe(0);
      expect(ferryPoseAt(leg * LEG_S + DOCK_S - 5).rampUp).toBe(1);
      expect(ferryPoseAt(leg * LEG_S + DOCK_S - 50).phase).toBe('warning');
      // and she docks at the other berth
      const arrived = ferryPoseAt((leg + 1) * LEG_S - 1);
      expect(Math.hypot(arrived.x - BERTHS[1 - leg].x, arrived.z - BERTHS[1 - leg].z)).toBeLessThan(1.5);
    }
    expect(CYCLE_S).toBe(52 * 60);
  });

  it('is a pure function of the clock: late joiners and private rooms agree', () => {
    for (const t of [0, 400, 900, 1500, 123456]) {
      expect(ferryPoseAt(t)).toEqual(ferryPoseAt(t + CYCLE_S * 7));
      expect(ferryPoseAt(t)).toEqual(ferryPoseAt(t - CYCLE_S * 3));
    }
  });

  it('never teleports and never exceeds a ship speed', () => {
    let prev = ferryPoseAt(0), maxV = 0;
    for (let t = 1; t <= CYCLE_S; t++) {
      const p = ferryPoseAt(t);
      const v = Math.hypot(p.x - prev.x, p.z - prev.z);
      maxV = Math.max(maxV, v);
      expect(v).toBeLessThan(13);
      prev = p;
    }
    expect(maxV).toBeGreaterThan(4);          // she really sails, not a drift
    expect(ROUTE_LEN).toBeGreaterThan(8000);  // out beyond sight and back
  });

  it('sails away until she disappears, is absent five minutes, reappears and parks bow-first', () => {
    // distance from the nearer berth: beyond FADE_FAR_M she is invisible from the quay, and that
    // spell lasts about five minutes on each leg, with no pop at either end (she crosses it sailing)
    for (const leg of [0, 1]) {
      let gone = 0, first = -1, last = -1, farthest = 0;
      for (let away = 0; away <= LEG_S - DOCK_S; away++) {
        const p = ferryPoseAt(leg * LEG_S + DOCK_S + away);
        const d = Math.min(...BERTHS.map((b) => Math.hypot(p.x - b.x, p.z - b.z)));
        farthest = Math.max(farthest, d);
        if (d > FADE_FAR_M) { gone++; if (first < 0) first = away; last = away; }
      }
      expect(farthest).toBeGreaterThan(4000);
      expect(Math.abs(gone - ABSENT_S)).toBeLessThan(30);
      expect(ferryPoseAt(leg * LEG_S + DOCK_S + first + 60).phase).toBe('absent');
      // she reappears heading back in, bow west, well before the berth
      const back = ferryPoseAt(leg * LEG_S + DOCK_S + last + 60);
      expect(back.phase).toBe('returning');
      expect(Math.sin(back.yaw)).toBeLessThan(-0.8);   // bow back west, following the return lane
    }
    // bow east at sea on the way out, bow west-northwest (the berth heading) for the final approach
    const bow = (yaw: number) => [Math.sin(yaw), Math.cos(yaw)];
    expect(bow(ferryPoseAt(DOCK_S + 350).yaw)[0]).toBeGreaterThan(0.8);
    for (const t of [LEG_S - 150, LEG_S - 30, LEG_S + DOCK_S + 30]) {
      const [bx, bz] = bow(ferryPoseAt(t).yaw);
      expect(bx).toBeLessThan(-0.9);
      expect(bz).toBeLessThan(0);
    }
    // both legs sail the same offshore lane east-south-east, through the harbour mouth
    const off1 = ferryPoseAt(DOCK_S + 350), off2 = ferryPoseAt(LEG_S + DOCK_S + 350);
    expect(Math.hypot(off2.x - off1.x, off2.z - off1.z)).toBeLessThan(250);
  });

  it('moves continuously within the second, not in one-second steps', () => {
    // Andrea, 18 Dec 2026: "va un po' a scatti" - the pose was read from a whole-second table,
    // so she stood still for a second and then jumped. At 60 fps every frame must move her by
    // about a sixtieth of her speed: no still frames, no jumps, in every phase of both legs.
    for (const leg of [0, 1]) {
      for (const away of [60, 180, 350, 600, 900, 1100]) {
        const speeds: number[] = [];
        let prev = ferryPoseAt(leg * LEG_S + DOCK_S + away);
        for (let f = 1; f <= 120; f++) {
          const p = ferryPoseAt(leg * LEG_S + DOCK_S + away + f / 60);
          speeds.push(Math.hypot(p.x - prev.x, p.z - prev.z) * 60);
          prev = p;
        }
        const sorted = [...speeds].sort((a, b) => a - b);
        const median = sorted[60];
        expect(median).toBeGreaterThan(0.5);
        expect(sorted[0]).toBeGreaterThan(median * 0.5);   // no still frame
        expect(sorted[119]).toBeLessThan(median * 1.6);    // no jump frame
      }
    }
  });

  it('out and back through the harbour mouth, never across the breakwaters', () => {
    // Andrea's photo, 18 Dec 2026: on the return she crossed the rocks instead of the passage.
    // The passage is HARBOUR_MOUTH, between the long breakwater tip and the south breakwater
    // tip; the rock lines either side of it (from water-zones.ts) must never be crossed, and
    // the mouth itself must be crossed twice per leg, well clear of both tips.
    type Pt = [number, number];
    const cross = (a: Pt, b: Pt, c: Pt, d: Pt): Pt | null => {
      const r: Pt = [b[0] - a[0], b[1] - a[1]], s: Pt = [d[0] - c[0], d[1] - c[1]];
      const den = r[0] * s[1] - r[1] * s[0];
      if (!den) return null;
      const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
      const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
      return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
    };
    const rocks: [Pt, Pt][] = [
      // the south-east breakwater, from the shore to its tip
      [[3841, 39], [3918, 3]], [[3918, 3], [4069, -139]], [[4069, -139], [4221, -493]],
      // the long breakwater (diga), from the town to its tip
      [[3578, -918], [3781, -839]], [[3781, -839], [4176, -680]], [[4176, -680], [4214, -674]],
    ];
    for (const leg of [0, 1]) {
      const mouthCrossings: Pt[] = [];
      let prev = ferryPoseAt(leg * LEG_S + DOCK_S);
      for (let away = 1; away <= LEG_S - DOCK_S; away++) {
        const p = ferryPoseAt(leg * LEG_S + DOCK_S + away);
        const a: Pt = [prev.x, prev.z], b: Pt = [p.x, p.z];
        for (const [c, d] of rocks) expect(cross(a, b, c, d)).toBeNull();
        const hit = cross(a, b, HARBOUR_MOUTH[0], HARBOUR_MOUTH[1]);
        if (hit) mouthCrossings.push(hit);
        prev = p;
      }
      expect(mouthCrossings).toHaveLength(2);   // out through the passage, back through it
      for (const hit of mouthCrossings)
        for (const tip of HARBOUR_MOUTH)
          expect(Math.hypot(hit[0] - tip[0], hit[1] - tip[1])).toBeGreaterThan(35);   // hull clears the rocks
    }
  });
});

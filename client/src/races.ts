/**
 * Paolino's races (mission.ts): the start by the statue and the checkpoints of each route. Data only, shared with the
 * server (racenet.ts checks the times it is sent against the routes' lengths).
 */

export interface Checkpoint { x: number; z: number; name?: string }

/** the start, on the road beside the statue (Piazza Carlo Emanuele III) */
export const RACE_START: Checkpoint = { x: 3429.2, z: -614.4, name: 'Statua di Carlo Emanuele III' };
/** the beach road (via delle spiagge): Giunco, Guidi, La Bobba, then straight on to La Caletta, about every 300 m, on the coastal road itself east of the salt pans */
export const RACE_CHECKPOINTS: Checkpoint[] = [
  { x: 3428.0, z: -307.2 }, { x: 3604.4, z: -50.0 }, { x: 3655.7, z: 231.0 }, { x: 3487.6, z: 498.1 },
  { x: 3445.2, z: 804.3 }, { x: 3308.3, z: 1077.6 }, { x: 3159.9, z: 1338.6 }, { x: 3140.2, z: 1658.4 },
  { x: 3113.3, z: 1985.3 }, { x: 3216.3, z: 2276.6 }, { x: 3334.9, z: 2575.7 }, { x: 3313.5, z: 2873.4 },
  { x: 3291.7, z: 3186.9 }, { x: 3186.6, z: 3463.8 }, { x: 2923.9, z: 3574.7 }, { x: 2634.6, z: 3717.1 },
  { x: 2453.9, z: 3979.5 }, { x: 2246.7, z: 4215.7 }, { x: 2092.4, z: 4503.0 }, { x: 1976.1, z: 4652.5 },
  { x: 1823.2, z: 4692.3 }, { x: 1543.8, z: 4566.9 }, { x: 1289.8, z: 4375.7 }, { x: 1014.9, z: 4219.6 },
  { x: 764.1, z: 4040.3 }, { x: 536.7, z: 3846.2 }, { x: 309.1, z: 3639.6 }, { x: 95.5, z: 3396.6 },
  { x: -152.6, z: 3204.5 }, { x: -356.8, z: 2956.7 }, { x: -535.4, z: 2708.5 }, { x: -708.8, z: 2474.3 },
];
export const RACE_FINISH: Checkpoint = { x: -772.9, z: 2407.3, name: 'La Caletta' };
export const RACE_ROUTE: Checkpoint[] = [...RACE_CHECKPOINTS, RACE_FINISH];

/** the cars Paolino lends for his races (assets/src/cars.py, drivable.py): the class, its name and sign in his panel,
 * its colour, and a letter for the lent car's id (car/drive.ts raceStart). The first is the one lent when none was
 * picked. All three are also parked in town, a handful each (survey_parking.py rare) */
export interface RaceCar { kind: string; name: string; icon: string; colour: string; code: string }
export const RACE_CARS: RaceCar[] = [
  { kind: 'sportiva', name: 'Coupé', icon: '🏎️', colour: '#c1121f', code: 's' },
  { kind: 'supercar', name: 'Supercar', icon: '⚡', colour: '#f2c200', code: 'x' },
  { kind: 'rally', name: 'Rally', icon: '💨', colour: '#f4f4f0', code: 'r' },
];

export interface Race { id: string; name: string; dest: string; km: string; route: Checkpoint[] }
const cps = (pts: [number, number][]): Checkpoint[] => pts.map(([x, z]) => ({ x, z }));
/** Paolino's races, all from the statue; routes computed on the car nav graph, checkpoints ~every 300 m */
export const RACES: Race[] = [
  { id: 'giunco', name: 'Statua → Giunco', dest: 'il Giunco', km: '3,2 km', route: [...cps([
    [3421.3,-324.9],[3583.7,-75.4],[3673.5,206.3],[3498.7,473.4],[3459.8,773],[3324.9,1049.1],
    [3159.9,1338.6],[3140.2,1658.4],[3203.2,1851.5]]), { x: 3523.7, z: 1757.7, name: 'Giunco' }] },
  { id: 'guidi', name: 'Statua → Guidi', dest: 'Guidi', km: '6,0 km', route: [...cps([
    [3421.3,-324.9],[3583.7,-75.4],[3673.5,206.3],[3498.7,473.4],[3459.8,773],[3324.9,1049.1],
    [3159.9,1338.6],[3140.2,1658.4],[3113.3,1985.3],[3216.3,2276.6],[3334.9,2575.7],[3313.5,2873.4],
    [3291.7,3186.9],[3186.6,3463.8],[2923.9,3574.7],[2634.6,3717.1],[2453.9,3979.5],[2282.4,4207.5]]),
    { x: 2480.9, z: 4373.1, name: 'Guidi' }] },
  { id: 'caletta', name: 'Statua → La Caletta', dest: 'La Caletta', km: '10,8 km', route: RACE_ROUTE },
  { id: 'faro', name: 'Statua → Faro', dest: 'il faro di Capo Sandalo', km: '11,0 km', route: [...cps([
    [3157.6,-609.8],[2985.5,-764.9],[2720,-810],[2523.5,-894.1],[2321,-957.6],[2167,-684.3],
    [2175.4,-418.9],[1919.6,-382.5],[1665.5,-382.3],[1497.2,-186.8],[1430.9,-294],[1262.2,-561.2],
    [955.8,-629.6],[646.6,-596],[332,-609],[21.1,-647.2],[-216.2,-843.3],[-416.3,-842.4],
    [-603.4,-583.2],[-804.2,-658.2],[-999.8,-887],[-1316,-785.6],[-1618.7,-762.1],[-1806.1,-991.1],
    [-2092.4,-1128.2],[-2383.5,-1245.3],[-2668.9,-1259.3],[-2925.8,-1236.8],[-3031.5,-1051.6],
    [-3212,-1278.6],[-3309.1,-1575.2],[-3462.2,-1516],[-3480.8,-1283.2],[-3601.1,-1075.1]]),
    { x: -3676.4, z: -901.7, name: 'Faro di Capo Sandalo' }] },
  // La Punta stays on the main roads (Strada Provinciale la Punta, then della Caletta): the old
  // checkpoint on the service road west of (3178.7,-2036.5) sent the race down a track where a
  // dry-stone wall crosses the carriageway at (3123,-2151) and another runs down its middle for
  // ~68 m, leaving less than a car's width either side (owner audit, 16 Dec 2026)
  { id: 'punta', name: 'Statua → La Punta', dest: 'La Punta', km: '5,4 km', route: [...cps([
    [3541.8,-907.4],[3420.4,-1164.6],[3295.1,-1420.8],[3218.4,-1724.2],[3178.7,-2036.5],
    [3202.5,-2250.4],[3116.1,-2445.2],[2945.8,-2471],[2814.8,-2723.7],[2730.6,-3012.8],[2804.4,-3298.3],
    [2877.9,-3617.8],[2947.2,-3928.2],[3065.8,-4211.1],[3191.3,-4507.4],[3320.9,-4777],
    [3354.9,-5076.8]]), { x: 3508.3, z: -5141.6, name: 'La Punta' }] },
];


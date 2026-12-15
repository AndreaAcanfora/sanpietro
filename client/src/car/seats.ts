import type { CarSpec } from './physics';

/**
 * Passengers: at most four people in a car, the driver and up to three passengers. Seat 0 is the driver's
 * (steal.ts); the passenger seats are 1 (front, beside the driver), 2 (rear left) and 3 (rear right). The
 * two-seater (`micro`, no rear bench in the model) takes only the front passenger: two people in all. A scooter or a
 * motorcycle goes two-up: seat 1 is the back of the saddle, behind the rider, and that is all (two people).
 *
 * Pure (no three.js): the game works out where a passenger sits and whether they may board, the server
 * (server/src/index.ts) keeps the seats and is the one that assigns them, so two people cannot take the
 * same seat and a fifth person is refused even if their client asks.
 */

/** people in a car at most, driver included */
export const MAX_OCCUPANTS = 4;
/** a passenger seat: 1 front, 2 rear left, 3 rear right (0 is the driver's) */
export type Seat = 1 | 2 | 3;
export const PASSENGER_SEATS: Seat[] = [1, 2, 3];
/** the two-wheelers (assets/src/bikes.py): the rider and one passenger on the back of the saddle */
const TWO_UP = new Set(['scooter', 'moto']);
/** is this kind a two-wheeler (it goes two-up, seat 1 behind the rider)? */
export const twoUp = (kind: string) => TWO_UP.has(kind);
/** how many people a car of this kind carries, driver included */
export const capacity = (kind: string) => (TWO_UP.has(kind) || kind === 'micro' ? 2 : MAX_OCCUPANTS);
/** the passenger seats a car of this kind has */
export const passengerSeats = (kind: string): Seat[] => PASSENGER_SEATS.filter((s) => s < capacity(kind));
/** slow enough to get in or out as a passenger (m/s, as for the driver in drive.ts) */
export const BOARD_SPEED = 0.7;
/** how far from the car's middle a passenger may board (m): beside the car, not across the street */
export const BOARD_DIST = 4.5;

/** a passenger in somebody else's car, sent with their pose (by the server, which assigned the seat) */
export interface RidePose { id: string; seat: Seat }
export function cleanRide(r: unknown): RidePose | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const o = r as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[0-9a-z_]{1,16}$/.test(o.id)) return undefined;
  if (o.seat !== 1 && o.seat !== 2 && o.seat !== 3) return undefined;
  return { id: o.id, seat: o.seat };
}

/**
 * The hip point of a passenger seat in the car's frame, from the driver's (`spec.seat`): the front passenger
 * mirrored across the middle, the rear bench 69 cm behind the front hips and 9 cm lower (the bench in
 * assets/src/drivable.py: its cushion centre is 69 cm behind the driver's hip, its top 9 cm below it).
 * On a two-wheeler seat 1 is the back of the saddle: centred, 38 cm behind the rider's hips and 2 cm higher
 * (the scooter's saddle, assets/src/bikes.py, runs z 0.08..0.70 with its top rising to the rear; the rider
 * sits at z 0.20, so the passenger's hips at z 0.58 are on the wide part, clear of the grab rail at z 0.62+).
 */
export function seatPoint(spec: CarSpec, seat: Seat): [number, number, number] {
  const [x, y, z] = spec.seat;
  if (spec.bike) return [0, y + 0.02, z + 0.38];
  if (seat === 1) return [-x, y, z];
  return [seat === 2 ? x : -x, y - 0.09, z + 0.69];
}
/** the body's root on a passenger seat (as seatRoot in steal.ts, for the driver) */
export function passengerRoot(spec: CarSpec, hips: [number, number, number], seat: Seat): [number, number, number] {
  const p = seatPoint(spec, seat);
  return [p[0] + hips[0], p[1] - hips[1], p[2] + hips[2]];
}
/** the eye of a passenger in the car's frame (the driver's eye, moved to their seat) */
export function passengerEye(spec: CarSpec, seat: Seat): [number, number, number] {
  const p = seatPoint(spec, seat);
  return [p[0], spec.eye[1] + (p[1] - spec.seat[1]), p[2] + (spec.eye[2] - spec.seat[2])];
}
/** where a passenger stands on getting out, in the car's frame: beside their seat, clear of the bodywork */
export function exitPoint(spec: CarSpec, seat: Seat): [number, number] {
  const p = seatPoint(spec, seat);
  // a two-wheeler's passenger gets off on its left, like the rider (the stand side, steal.ts)
  return [(spec.bike ? -1 : Math.sign(p[0])) * (spec.W / 2 + 0.55), p[2]];
}

/** the sitting clip for a passenger seat (anims.ts): the right-hand seats use the passenger side's mirror
 * image from #116 (car_sit_r), the rear-left the driver's; on a two-wheeler the pillion clip of its style
 * (scooter_passenger / moto_passenger: feet on the rear pegs, hands holding on) */
export const passengerClip = (seat: Seat, spec?: CarSpec) =>
  spec?.bike ? `${spec.ride === 'moto' ? 'moto' : 'scooter'}_passenger` : seat === 2 ? 'car_sit' : 'car_sit_r';

/** why boarding was refused (the game says it in Italian, the server sends the word) */
export type BoardRefusal = 'full' | 'moving' | 'far' | 'no-driver' | 'already' | 'driving' | 'dead';

/**
 * May this player board that car as a passenger? The driver must be settled in the driver's seat (steal.ts
 * steps 5..7: hotwire, crank, drive) and
 * stopped, the player beside it and not already in a car, and a seat free: driver + passengers < capacity,
 * so the fifth person (the third, in the two-seater and on a two-wheeler) is refused `full`.
 */
export function boardRefusal(o: {
  /** the driver's step in the car (steal.ts), undefined if nobody drives it */
  driverStep?: number; /** the car's speed (m/s) */ speed: number;
  /** the player's distance from the car's middle (m) */ dist: number;
  /** passengers already in it */ passengers: number; kind: string;
  /** the player is already a passenger somewhere */ seated: boolean;
  /** the player drives a car themselves */ driving: boolean; dead: boolean;
}): BoardRefusal | null {
  if (o.dead) return 'dead';
  if (o.driving) return 'driving';
  if (o.seated) return 'already';
  // not while they are still getting in: by the passenger's door (#116) close (4) and slide (11) put the
  // driver in/through the front passenger seat, and outSlide (12) takes them back through it to get out
  if (o.driverStep === undefined || o.driverStep < 5 || o.driverStep > 7) return 'no-driver';
  if (Math.abs(o.speed) > BOARD_SPEED) return 'moving';
  if (o.dist > BOARD_DIST) return 'far';
  if (1 + o.passengers >= capacity(o.kind)) return 'full';
  return null;
}

/**
 * Who sits where: car id -> seat -> player id. The server's copy is the authority; a player holds at most
 * one seat, a seat at most one player, and a car never more passengers than it has seats for.
 */
export class SeatBook {
  private cars = new Map<string, Map<Seat, string>>();
  private of = new Map<string, { car: string; seat: Seat }>();

  /** the seat a player holds, if any */
  seatOf(player: string): { car: string; seat: Seat } | undefined { return this.of.get(player); }
  /** the passengers of a car, by seat */
  list(car: string): { seat: Seat; id: string }[] {
    return [...(this.cars.get(car) ?? [])].map(([seat, id]) => ({ seat, id })).sort((a, b) => a.seat - b.seat);
  }
  passengers(car: string): number { return this.cars.get(car)?.size ?? 0; }
  /** cars with passengers in them (to tell who has just connected) */
  occupied(): string[] { return [...this.cars.keys()]; }

  /**
   * Give the player the first free passenger seat of the car (front first). False when they already hold a
   * seat (anywhere) or the car has none free: the fifth person (the third on a two-wheeler), and a second
   * claim on a taken seat.
   */
  take(player: string, car: string, kind: string): Seat | undefined {
    if (this.of.has(player)) return undefined;
    const seats = this.cars.get(car) ?? new Map<Seat, string>();
    const seat = passengerSeats(kind).find((s) => !seats.has(s));
    if (seat === undefined) return undefined;
    seats.set(seat, player);
    this.cars.set(car, seats);
    this.of.set(player, { car, seat });
    return seat;
  }

  /** free the player's seat (they got out, died or left): which car and seat it was, if any */
  release(player: string): { car: string; seat: Seat } | undefined {
    const held = this.of.get(player);
    if (!held) return undefined;
    this.of.delete(player);
    const seats = this.cars.get(held.car);
    seats?.delete(held.seat);
    if (seats && !seats.size) this.cars.delete(held.car);
    return held;
  }
}

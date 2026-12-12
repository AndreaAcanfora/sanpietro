import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  boardRefusal, capacity, cleanRide, exitPoint, MAX_OCCUPANTS, passengerClip, passengerEye, passengerRoot, passengerSeats,
  SeatBook, seatPoint,
} from '../src/car/seats';
import type { CarSpec } from '../src/car/physics';

const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8')) as Record<string, CarSpec>;
const HIPS: [number, number, number] = [0, 0.95, 0.01];
/** beside a stopped car with its driver in it, nothing in the way */
const beside = { driverStep: 7, speed: 0, dist: 2, passengers: 0, kind: 'utilitaria', seated: false, driving: false, dead: false };

describe('passenger seats (at most four people in a car)', () => {
  it('four people in all, two in the two-seater', () => {
    expect(MAX_OCCUPANTS).toBe(4);
    for (const kind of Object.keys(specs)) expect(capacity(kind)).toBe(kind === 'micro' ? 2 : specs[kind].bike ? 1 : 4);
    // a scooter or a motorcycle: the rider alone
    expect(passengerSeats('scooter')).toEqual([]);
    expect(passengerSeats('moto')).toEqual([]);
    expect(passengerSeats('utilitaria')).toEqual([1, 2, 3]);
    expect(passengerSeats('micro')).toEqual([1]);
  });

  it('the seats are distinct places in the car: front beside the driver, rear left and right behind', () => {
    for (const s of Object.values(specs).filter((c) => !c.bike)) {
      const front = seatPoint(s, 1), rl = seatPoint(s, 2), rr = seatPoint(s, 3);
      expect(front).toEqual([-s.seat[0], s.seat[1], s.seat[2]]);          // mirrored from the driver's seat
      expect(rl[0]).toBe(s.seat[0]); expect(rr[0]).toBe(-s.seat[0]);       // left and right
      expect(rl[2]).toBeGreaterThan(s.seat[2] + 0.5);                      // behind the front seats
      expect(rl[1]).toBeLessThan(s.seat[1]);                               // the bench is lower
      for (const p of [front, rl, rr]) {
        expect(Math.abs(p[0])).toBeLessThan(s.W / 2);                      // inside the bodywork
        expect(Math.abs(p[2])).toBeLessThan(s.L / 2);
      }
      // the root puts the hips on the seat, the eye where the driver's is, moved to the seat
      expect(passengerRoot(s, HIPS, 1)[1]).toBeCloseTo(s.seat[1] - 0.95, 6);
      expect(passengerEye(s, 1)).toEqual([-s.seat[0], s.eye[1], s.seat[2] + (s.eye[2] - s.seat[2])]);
      // getting out: beside the seat, clear of the bodywork, on the seat's side
      expect(exitPoint(s, 1)[0]).toBeGreaterThan(s.W / 2);
      expect(exitPoint(s, 2)[0]).toBeLessThan(-s.W / 2);
      expect(exitPoint(s, 2)[1]).toBe(rl[2]);
    }
  });

  it('boarding: the driver in and stopped, beside the car, a seat free', () => {
    expect(boardRefusal(beside)).toBeNull();
    expect(boardRefusal({ ...beside, passengers: 2 })).toBeNull();          // the fourth person gets in
    expect(boardRefusal({ ...beside, passengers: 3 })).toBe('full');        // the fifth does not
    expect(boardRefusal({ ...beside, kind: 'micro', passengers: 1 })).toBe('full');
    expect(boardRefusal({ ...beside, driverStep: undefined })).toBe('no-driver');
    expect(boardRefusal({ ...beside, driverStep: 3 })).toBe('no-driver');   // still getting in
    expect(boardRefusal({ ...beside, driverStep: 4 })).toBe('no-driver');   // closing the passenger door, in seat 1 (#116)
    expect(boardRefusal({ ...beside, driverStep: 11 })).toBe('no-driver');  // sliding over to the wheel, through seat 1
    expect(boardRefusal({ ...beside, driverStep: 5 })).toBeNull();          // settled at the wheel (hot-wiring)
    expect(boardRefusal({ ...beside, driverStep: 9 })).toBe('no-driver');   // getting out
    expect(boardRefusal({ ...beside, driverStep: 12 })).toBe('no-driver');  // sliding back through seat 1 to get out
    expect(boardRefusal({ ...beside, speed: 3 })).toBe('moving');
    expect(boardRefusal({ ...beside, speed: -3 })).toBe('moving');
    expect(boardRefusal({ ...beside, dist: 9 })).toBe('far');
    expect(boardRefusal({ ...beside, seated: true })).toBe('already');
    expect(boardRefusal({ ...beside, driving: true })).toBe('driving');
    expect(boardRefusal({ ...beside, dead: true })).toBe('dead');
  });

  it('the seat book: front first, no duplicates, the fifth refused, leaving frees the seat', () => {
    const book = new SeatBook();
    expect(book.take('a', 'car1', 'utilitaria')).toBe(1);
    expect(book.take('b', 'car1', 'utilitaria')).toBe(2);
    expect(book.take('c', 'car1', 'utilitaria')).toBe(3);
    expect(book.passengers('car1')).toBe(3);
    expect(book.take('d', 'car1', 'utilitaria')).toBeUndefined();           // driver + 3 = 4: no fifth
    expect(book.take('a', 'car2', 'utilitaria')).toBeUndefined();           // one seat per player
    expect(book.list('car1')).toEqual([{ seat: 1, id: 'a' }, { seat: 2, id: 'b' }, { seat: 3, id: 'c' }]);
    expect(book.seatOf('b')).toEqual({ car: 'car1', seat: 2 });
    // b gets out (or dies, or disconnects): the seat is free for the next person, and only that seat
    expect(book.release('b')).toEqual({ car: 'car1', seat: 2 });
    expect(book.release('b')).toBeUndefined();
    expect(book.take('d', 'car1', 'utilitaria')).toBe(2);
    expect(book.passengers('car1')).toBe(3);
    // the two-seater takes one passenger
    expect(book.take('e', 'car2', 'micro')).toBe(1);
    expect(book.take('f', 'car2', 'micro')).toBeUndefined();
    // everybody out: the car is forgotten
    for (const p of ['a', 'c', 'd']) book.release(p);
    expect(book.occupied()).toEqual(['car2']);
    expect(book.list('car1')).toEqual([]);
  });

  it('right-hand seats sit with the mirrored clip of the passenger side (#116)', () => {
    expect(passengerClip(1)).toBe('car_sit_r');
    expect(passengerClip(3)).toBe('car_sit_r');
    expect(passengerClip(2)).toBe('car_sit');
  });

  it('a ride from the network is cleaned to a car and a passenger seat', () => {
    expect(cleanRide({ id: 'gar1', seat: 2 })).toEqual({ id: 'gar1', seat: 2 });
    expect(cleanRide({ id: 'gar1', seat: 0 })).toBeUndefined();             // the driver's seat is not a ride
    expect(cleanRide({ id: 'gar1', seat: 4 })).toBeUndefined();
    expect(cleanRide({ id: 'GAR 1', seat: 1 })).toBeUndefined();
    expect(cleanRide(null)).toBeUndefined();
    expect(cleanRide('gar1')).toBeUndefined();
  });
});

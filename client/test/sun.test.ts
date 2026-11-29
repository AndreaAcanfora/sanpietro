import { describe, expect, it } from 'vitest';
import { romeOffset, romeToUTC, sunPosition } from '../src/sun';

const LAT = 39.14, LON = 8.31; // Carloforte
const deg = (r: number) => (r * 180) / Math.PI;

describe('sunPosition', () => {
  it('is highest near solar noon at the summer solstice', () => {
    // solar noon in Carloforte is about 11:27 UTC in late June
    const { elevation, azimuth } = sunPosition(Date.UTC(2026, 5, 21, 11, 27), LAT, LON);
    expect(deg(elevation)).toBeGreaterThan(73.5);
    expect(deg(elevation)).toBeLessThan(75);
    expect(Math.abs(deg(azimuth) - 180)).toBeLessThan(5);
  });
  it('rises in the east-south-east in winter, below the horizon at midnight', () => {
    const am = sunPosition(romeToUTC(2026, 12, 21, 8), LAT, LON);
    expect(deg(am.azimuth)).toBeGreaterThan(110);
    expect(deg(am.azimuth)).toBeLessThan(135);
    expect(deg(sunPosition(romeToUTC(2026, 12, 21, 0), LAT, LON).elevation)).toBeLessThan(-60);
  });
  it('sets in the west in the evening', () => {
    const pm = sunPosition(romeToUTC(2026, 6, 21, 20.5), LAT, LON);
    expect(deg(pm.azimuth)).toBeGreaterThan(290);
    expect(deg(pm.elevation)).toBeLessThan(4);
  });
});

describe('romeOffset', () => {
  it('switches with daylight saving time', () => {
    expect(romeOffset(2026, 1, 15)).toBe(1);
    expect(romeOffset(2026, 7, 15)).toBe(2);
    expect(romeOffset(2026, 3, 29)).toBe(2);   // last Sunday of March 2026
    expect(romeOffset(2026, 3, 28)).toBe(1);
    expect(romeOffset(2026, 10, 25)).toBe(1);  // last Sunday of October 2026
    expect(romeOffset(2026, 10, 24)).toBe(2);
  });
});

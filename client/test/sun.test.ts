import { describe, expect, it } from 'vitest';
import { gameSun, romeOffset, romeToUTC, sunPosition } from '../src/sun';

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

describe('gameSun', () => {
  it('rises due east at 06:00, stands due south at noon, sets due west at 18:00', () => {
    const rise = gameSun(6, LAT), noon = gameSun(12, LAT), set = gameSun(18, LAT), night = gameSun(0, LAT);
    expect(deg(rise.elevation)).toBeCloseTo(0, 6);
    expect(deg(rise.azimuth)).toBeCloseTo(90, 6);
    expect(deg(noon.azimuth)).toBeCloseTo(180, 6);
    expect(deg(noon.elevation)).toBeCloseTo(90 - LAT, 6);
    expect(deg(set.elevation)).toBeCloseTo(0, 6);
    expect(deg(set.azimuth)).toBeCloseTo(270, 6);
    expect(deg(night.elevation)).toBeCloseTo(LAT - 90, 6);
  });
  it('is in the east all morning and in the west all afternoon, always to the south of the east-west line by day', () => {
    for (let h = 6.25; h < 12; h += 0.25) {
      const s = gameSun(h, LAT), a = deg(s.azimuth);
      expect(a).toBeGreaterThan(90);
      expect(a).toBeLessThan(180);
      expect(deg(gameSun(24 - h, LAT).azimuth)).toBeCloseTo(360 - a, 6);   // the afternoon mirrors the morning
    }
  });
});

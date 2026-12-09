// Sun position and Europe/Rome civil time, no dependencies.

const RAD = Math.PI / 180;

/** Solar elevation and azimuth (radians; azimuth from north, clockwise) for a UTC instant. */
export function sunPosition(utcMs: number, latDeg: number, lonDeg: number): { elevation: number; azimuth: number } {
  const d = utcMs / 86400000 - 10957.5;                // days since J2000.0
  const g = RAD * (357.529 + 0.98560028 * d);          // mean anomaly
  const q = 280.459 + 0.98564736 * d;                  // mean longitude (deg)
  const L = RAD * (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const e = RAD * (23.439 - 0.00000036 * d);
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const H = gmst * 15 * RAD + lonDeg * RAD - ra;
  const lat = latDeg * RAD;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  const azimuth = Math.atan2(-Math.cos(dec) * Math.sin(H), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H));
  return { elevation, azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI) };
}

/**
 * The game's sun: the sun of the equinox all year round, so that it rises due east at 06:00, stands due south at
 * 12:00 (90 - latitude degrees up) and sets due west at 18:00, every day. `hours` is the hour of the game's day.
 * Elevation and azimuth in radians, azimuth from north, clockwise (as sunPosition).
 */
export function gameSun(hours: number, latDeg: number): { elevation: number; azimuth: number } {
  const H = (hours - 12) * 15 * RAD;   // hour angle: 0 at noon, -90 degrees at 06:00
  const lat = latDeg * RAD;
  const elevation = Math.asin(Math.cos(lat) * Math.cos(H));
  const azimuth = Math.atan2(-Math.sin(H), -Math.sin(lat) * Math.cos(H));
  return { elevation, azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI) };
}

/** Hours to add to UTC in Italy on that day: +2 from the last Sunday of March to the last Sunday of October. */
export function romeOffset(year: number, month: number, day: number): number {
  const lastSunday = (m: number) => {
    const last = new Date(Date.UTC(year, m, 0));      // last day of month m (1-based)
    return last.getUTCDate() - last.getUTCDay();
  };
  const md = month * 100 + day;
  const start = 300 + lastSunday(3), end = 1000 + lastSunday(10);
  return md >= start && md < end ? 2 : 1;
}

/** UTC milliseconds of a Rome local date and decimal hour. */
export function romeToUTC(year: number, month: number, day: number, hours: number): number {
  return Date.UTC(year, month - 1, day) + (hours - romeOffset(year, month, day)) * 3600e3;
}

/** Today's Rome date and current Rome decimal hour. */
export function romeNow(now = Date.now()): { year: number; month: number; day: number; hours: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { year: +p.year, month: +p.month, day: +p.day, hours: +p.hour + +p.minute / 60 };
}

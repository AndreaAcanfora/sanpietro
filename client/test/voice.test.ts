import { describe, expect, it } from 'vitest';
import { isIOS, voiceVolume } from '../src/voice';

describe('isIOS', () => {
  it('iPhone and iPad user agents', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', 'iPhone', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 'iPad', 5)).toBe(true);
  });

  it('an iPad reporting as a Mac is still iOS, a real Mac is not', () => {
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 0)).toBe(false);
  });

  it('Android is not iOS', () => {
    expect(isIOS('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', 'Linux armv8l', 5)).toBe(false);
  });
});

describe('voiceVolume', () => {
  it('full volume at any distance: no 12 m limit, everybody online hears', () => {
    expect(voiceVolume(0)).toBe(1);
    expect(voiceVolume(12)).toBe(1);
    expect(voiceVolume(100)).toBe(1);
    expect(voiceVolume(5000)).toBe(1);
  });
});

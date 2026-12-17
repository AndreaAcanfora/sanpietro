/**
 * Which cascade's shadow map to draw again this frame (cascades.ts, webgpu-sky.ts), on the high tier.
 *
 * All three were drawn together every second frame: that frame took ~10 ms longer than the next on a Mac with the
 * node renderer, and the uneven frames (27, 40, 27, 40 ms) read as stutter at the same average frame rate. Now one
 * is drawn each frame: the near one (0-20 m, where moving shadows show) every second frame as before, the middle and
 * far ones (20-100 m, 100-400 m) every fourth, in between. Each frame costs the same, and less in total: one
 * cascade a frame instead of one and a half.
 */
export function cascadeForFrame(frame: number): number {
  if (frame % 2 === 0) return 0;
  return frame % 4 === 1 ? 1 : 2;
}

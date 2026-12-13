/**
 * Dynamic resolution scaling, the way console games hold their frame rate: the render scale
 * follows the measured frame time, down fast when frames run long, back up slowly only with
 * sustained headroom, so it does not oscillate. The HUD and menus are DOM and stay sharp;
 * only the 3D view softens, briefly, instead of the frame rate collapsing.
 *
 * It goes by the median frame of each window, not the mean: one long frame (a hitch: a model's textures arriving, a
 * shader) is not a slow GPU, and lowering the resolution for it reallocated the drawing buffers (and the
 * post-processing's targets on the high tier), a second hitch right after the first, and a third when it came back up.
 */
export class DynamicResolution {
  scale = 1;
  private frames = 0;
  private times: Float64Array;
  private good = 0;

  constructor(private min = 0.55, private window = 45) {
    this.times = new Float64Array(window);
  }

  /** at the lowest scale: the frames are still too long (quality.ts lowers the tier) */
  get atMin() { return this.scale <= this.min + 1e-9; }

  /** Feed one frame's duration (seconds). Returns the new scale when it changed, else undefined. */
  frame(dt: number): number | undefined {
    this.times[this.frames++] = dt;
    if (this.frames < this.window) return undefined;
    this.frames = 0;
    this.times.sort();
    const mid = this.times[this.window >> 1];
    if (mid > 0.019 && this.scale > this.min) {
      this.scale = Math.max(this.min, this.scale * 0.85);
      this.good = 0;
      return this.scale;
    }
    if (mid < 0.0135 && this.scale < 1) {
      if (++this.good >= 2) {
        this.scale = Math.min(1, this.scale * 1.08);
        this.good = 0;
        return this.scale;
      }
      return undefined;
    }
    if (mid >= 0.0135) this.good = 0;
    return undefined;
  }
}

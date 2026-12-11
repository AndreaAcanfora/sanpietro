/**
 * Dynamic resolution scaling, the way console games hold their frame rate: the render scale
 * follows the measured frame time, down fast when frames run long, back up slowly only with
 * sustained headroom, so it does not oscillate. The HUD and menus are DOM and stay sharp;
 * only the 3D view softens, briefly, instead of the frame rate collapsing.
 */
export class DynamicResolution {
  scale = 1;
  private frames = 0;
  private time = 0;
  private good = 0;

  constructor(private min = 0.55, private window = 45) {}

  /** at the lowest scale: the frames are still too long (quality.ts lowers the tier) */
  get atMin() { return this.scale <= this.min + 1e-9; }

  /** Feed one frame's duration (seconds). Returns the new scale when it changed, else undefined. */
  frame(dt: number): number | undefined {
    this.frames++;
    this.time += dt;
    if (this.frames < this.window) return undefined;
    const avg = this.time / this.frames;
    this.frames = 0;
    this.time = 0;
    if (avg > 0.019 && this.scale > this.min) {
      this.scale = Math.max(this.min, this.scale * 0.85);
      this.good = 0;
      return this.scale;
    }
    if (avg < 0.0135 && this.scale < 1) {
      if (++this.good >= 2) {
        this.scale = Math.min(1, this.scale * 1.08);
        this.good = 0;
        return this.scale;
      }
      return undefined;
    }
    if (avg >= 0.0135) this.good = 0;
    return undefined;
  }
}

/**
 * Dynamic resolution scaling, the way console games hold their frame rate: the render scale
 * follows the measured frame time, down fast when frames run long, back up slowly only with
 * sustained headroom, so it does not oscillate. The HUD and menus are DOM and stay sharp;
 * only the 3D view softens, briefly, instead of the frame rate collapsing.
 *
 * It goes by the median frame of each window, not the mean: one long frame (a hitch: a model's textures arriving, a
 * shader) is not a slow GPU, and lowering the resolution for it reallocated the drawing buffers (and the
 * post-processing's targets on the high tier), a second hitch right after the first, and a third when it came back up.
 *
 * Where the browser reports the GPU time of each frame (gputime.ts), the scale follows that instead: a lower
 * resolution only saves the card's work. When the frames are long because of the main thread (the node renderer of
 * ?webgpu, a busy CPU) the scale stays where the card is fine, and `cpuBound` says so, so that quality.ts can lower
 * the tier (fewer objects and shadows, which is what costs the CPU) instead of blurring the view for nothing.
 */
export class DynamicResolution {
  scale = 1;
  /** the last window's frames were too long while the GPU had time to spare */
  cpuBound = false;
  private frames = 0;
  private times: Float64Array;
  private gpu: Float64Array;
  private gpuN = 0;
  private good = 0;

  constructor(private min = 0.55, private window = 45) {
    this.times = new Float64Array(window);
    this.gpu = new Float64Array(window);
  }

  /** at the lowest scale: the frames are still too long (quality.ts lowers the tier) */
  get atMin() { return this.scale <= this.min + 1e-9; }

  /**
   * Feed one frame's duration and, when known, the GPU time of a recent frame (seconds). Returns the new scale when
   * it changed, else undefined.
   */
  frame(dt: number, gpu?: number): number | undefined {
    this.times[this.frames++] = dt;
    if (gpu !== undefined) this.gpu[this.gpuN++] = gpu;
    if (this.frames < this.window) return undefined;
    this.frames = 0;
    this.times.sort();
    const frameMid = this.times[this.window >> 1];
    // the GPU's median when most of the window has one (the timer can skip frames or stop answering)
    const known = this.gpuN >= this.window >> 1;
    const gpuMid = known ? this.gpu.subarray(0, this.gpuN).sort()[this.gpuN >> 1] : frameMid;
    this.gpuN = 0;
    this.cpuBound = known && frameMid > 0.019 && gpuMid <= 0.019;
    const mid = gpuMid;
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

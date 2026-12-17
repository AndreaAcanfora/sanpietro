/**
 * How long the graphics card spends on each frame, so the dynamic resolution (perf.ts) can tell a slow GPU from a
 * slow CPU. The frame time alone cannot: with the node renderer (?webgpu) the main thread, not the card, holds the
 * game near 30 fps on a fast Mac, and lowering the resolution for it only blurred the view (#194).
 *
 * The answer arrives a few frames late (the card reports when it is done), so `ms` is the latest one known, or
 * undefined where the browser offers no timer (Safari's WebGL, ?nogputime) or before the first one arrives.
 */
export interface GpuTimer {
  /** at the start of the frame, before anything is drawn */
  begin(): void;
  /** after the last draw of the frame */
  end(): void;
  /** the GPU time of a recent frame, in milliseconds */
  readonly ms: number | undefined;
}

interface TimerQueryExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** WebGL 2: one EXT_disjoint_timer_query_webgl2 query around each frame, read back when the card has finished it */
export class WebGLGpuTimer implements GpuTimer {
  ms: number | undefined;
  private pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private free: WebGLQuery[] = [];

  private constructor(private gl: WebGL2RenderingContext, private ext: TimerQueryExt) {}

  static create(gl: WebGL2RenderingContext): WebGLGpuTimer | undefined {
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExt | null;
    return ext ? new WebGLGpuTimer(gl, ext) : undefined;
  }

  begin() {
    this.poll();
    // a frame that never reached end() (it threw): its query would time everything since, drop it
    if (this.active) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.gl.deleteQuery(this.active); this.active = null; }
    // a card that has fallen far behind: skip the frame rather than pile up queries
    if (this.pending.length >= 8) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  end() {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  private poll() {
    const gl = this.gl;
    // a disjoint event (clock change, power state) spoils every query in flight
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length) {
      const q = this.pending[0];
      if (!disjoint && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      if (!disjoint) this.ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      this.free.push(q);
    }
  }
}

/**
 * The node renderer's own timestamps on its WebGL 2 backend (trackTimestamp, webgpu.ts): `resolve` returns the GPU
 * time of every render pass since the previous call, so it is divided by the frames in between. One resolve at a
 * time. (Not on the WebGPU backend: there three returns the passes of the last frame only, summed, and on Apple GPUs
 * their spans overlap.)
 */
export class ResolvingGpuTimer implements GpuTimer {
  ms: number | undefined;
  private frames = 0;
  private busy = false;

  constructor(private resolve: () => Promise<number | undefined>) {}

  begin() {}

  end() {
    this.frames++;
    if (this.busy) return;
    const frames = this.frames;
    this.frames = 0;
    this.busy = true;
    this.resolve().then((total) => {
      if (total !== undefined && total > 0) this.ms = total / frames;
    }).catch(() => undefined).finally(() => { this.busy = false; });
  }
}

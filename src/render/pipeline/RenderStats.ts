import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { GameState } from '@core/fsm/GameState';

/** Development console: mirrorPerf.report(). Only scalar counters are touched during play. */
export class RenderStats {
  private readonly intervals = new Float32Array(16384);
  private previous = 0;
  private samples = 0;
  private time = 0;
  private js = 0;
  private draws = 0;
  private peak = 0;

  constructor(private readonly engine: AbstractEngine, private readonly planar: boolean, private readonly particles: string) {}

  public reset(): void {
    this.previous = this.samples = this.time = this.js = this.draws = this.peak = 0;
  }

  public sample(state: GameState, start: number): void {
    const calls = this.engine._drawCalls.current;
    if (state === GameState.Playing || state === GameState.Dead || state === GameState.Clear) {
      this.peak = Math.max(this.peak, calls);
    }
    if (state !== GameState.Playing) { this.previous = 0; return; }
    if (this.previous) {
      const dt = start - this.previous;
      this.intervals[this.samples % this.intervals.length] = dt;
      this.samples++;
      this.time += dt;
      this.js += performance.now() - start;
      this.draws += calls;
    }
    this.previous = start;
  }

  public report() {
    const sorted = this.intervals.slice(0, Math.min(this.samples, this.intervals.length)).sort();
    return { backend: this.engine.isWebGPU ? 'WebGPU' : 'WebGL2', reflection: this.planar ? 'planar' : 'symmetry', particles: this.particles,
      bloom: true, width: this.engine.getRenderWidth(true), height: this.engine.getRenderHeight(true),
      frames: this.samples, fps: this.time ? 1000*this.samples/this.time : 0, p99FrameMs: sorted[Math.ceil(sorted.length*0.99)-1] ?? 0,
      meanMainThreadMs: this.js/Math.max(1,this.samples), meanDrawCalls: this.draws/Math.max(1,this.samples), maxDrawCalls: this.peak };
  }
}

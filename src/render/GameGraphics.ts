import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Track } from '@core/chart/Track';
import type { RunSnapshot } from '@core/fsm/GameRun';
import type { Reflection } from '@schema/settings.schema';
import { createGraphicsEngine } from './EngineBootstrap';
import { TrackScene } from './TrackScene';

function usePlane(engine: AbstractEngine, mode: Reflection): boolean {
  return engine.isWebGPU && mode !== 'symmetry' && (mode === 'planar' || !matchMedia('(pointer: coarse)').matches);
}

export class GameGraphics {
  private closed = false;
  private constructor(readonly engine: AbstractEngine, private readonly track: Track, public world: TrackScene, private planar: boolean) {}

  static async open(canvas: HTMLCanvasElement, track: Track, state: Readonly<RunSnapshot>, mode: Reflection, webgl: boolean): Promise<GameGraphics> {
    const engine = await createGraphicsEngine(canvas, webgl);
    try {
      const planar = usePlane(engine, mode);
      const world = new TrackScene(engine, track, planar);
      await world.prepare(state);
      return new GameGraphics(engine,track,world,planar);
    } catch (error) { engine.dispose(); throw error; }
  }

  get quality(): string {
    return (this.engine.isWebGPU ? 'WebGPU' : 'WebGL2') + ' · ' + (this.planar ? '平面反射' : '对称倒影');
  }

  async reflect(mode: Reflection, state: Readonly<RunSnapshot>, crown: boolean, seed: number): Promise<void> {
    const planar = usePlane(this.engine, mode);
    if (planar === this.planar || this.closed) return;
    const next = new TrackScene(this.engine,this.track,planar);
    try {
      next.reset(seed);
      await next.prepare(state);
      if (crown && !this.closed) await next.setCrown(true);
    } catch (error) { next.dispose(); throw error; }
    if (this.closed) { next.dispose(); return; }
    this.world.dispose();
    this.world = next;
    this.planar = planar;
    next.publishStats();
  }

  dispose(): void {
    this.closed = true;
    this.engine.stopRenderLoop();
    this.engine.dispose();
    if (this.world.stats && Reflect.get(window,'mirrorPerf') === this.world.stats) {
      Reflect.deleteProperty(window,'mirrorPerf');
      Reflect.deleteProperty(window,'mirrorBudget');
    }
  }
}

import type { Track } from '../chart/Track';
import { BIG_JUMP_HEIGHT, ELEVATION_STEP, NORMAL_JUMP_HEIGHT, TILE_SPACING, type KinematicSample } from './Kinematics';

// Shared dimensions keep the rendered solids and the swept contact points aligned.
export const TILE_WIDTH = 1.70;
export const PLAYER_SIZE = 0.62;
export const SPIKE_RADIUS = 0.56;
export const SPIKE_HEIGHT = 1.05;
export type DeathReason = 'spike' | 'gap' | 'wall';

export class Flight {
  public start = 0;
  public end = 1;
  public big = false;
  public impact = Infinity;
  public hazard: DeathReason | null = null;
  private fromY = 0;
  private toY = 0;
  private height = 0;

  public launch(track: Track, start: number, big: boolean): void {
    const from = track.tiles[start];
    const next = track.tiles[start + 1];
    const vault = big && (next.type === 'gap' || next.type === 'spike');
    this.start = start;
    this.end = Math.min(start + (vault ? 2 : 1), track.lastBeat);
    this.big = big;
    this.impact = Infinity;
    this.hazard = null;
    this.fromY = from.elevation * ELEVATION_STEP;
    const landing = track.tiles[this.end];
    this.toY = landing.type === 'gap' ? this.fromY : landing.elevation * ELEVATION_STEP;
    // A passive bounce stays below a riser. A deliberate jump can climb one tier.
    this.height = big ? BIG_JUMP_HEIGHT : Math.min(NORMAL_JUMP_HEIGHT, ELEVATION_STEP * 0.6);
    for (let i = start + 1; i <= this.end; i++) {
      const tile = track.tiles[i];
      if (tile.type !== 'gap' && tile.elevation > from.elevation + (big ? 1 : 0)) {
        this.toY = this.fromY;
        this.impact = i - (TILE_WIDTH + PLAYER_SIZE) / (2 * TILE_SPACING);
        this.hazard = 'wall';
        return;
      }
      if (i === this.end && tile.type === 'spike') {
        this.impact = this.spikeContact(i, tile.elevation * ELEVATION_STEP);
        this.hazard = 'spike';
        return;
      }
    }
    if (landing.type === 'gap') {
      this.impact = this.end;
      this.hazard = 'gap';
    }
  }

  private floorAtPhase(f: number): number {
    if (this.toY === this.fromY) return this.fromY;
    // Keep the takeoff elevation until the entire cube clears the last
    // intervening column. A deep drop must not pull a vault through its spike.
    if (this.toY < this.fromY) {
      const span = this.end - this.start;
      const clear = (span - 1 + (TILE_WIDTH + PLAYER_SIZE) / (2 * TILE_SPACING)) / span;
      f = Math.max(0, (f - clear) / (1 - clear));
    }
    return this.fromY + (this.toY - this.fromY) * f * f * (3 - 2 * f);
  }

  private yAt(beat: number): number {
    const f = (beat - this.start) / (this.end - this.start);
    return this.floorAtPhase(f) + 4 * this.height * f * (1 - f);
  }

  public sample(beat: number, out: KinematicSample & { floorY: number }): void {
    const f = (beat - this.start) / (this.end - this.start);
    out.x = beat * TILE_SPACING;
    out.floorY = this.floorAtPhase(f);
    out.y = out.floorY + 4 * this.height * f * (1 - f);
    out.phase = f;
  }

  private spikeContact(center: number, baseY: number): number {
    // A landing at the center is inside the cone. Find first contact with its
    // front face on the analytic arc, once at launch, to sub-sample precision.
    let low = center - (SPIKE_RADIUS + PLAYER_SIZE / 2) / TILE_SPACING;
    let high = center;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      const distance = Math.max(0, (center - mid) * TILE_SPACING - PLAYER_SIZE / 2);
      const surfaceY = baseY + SPIKE_HEIGHT * (1 - distance / SPIKE_RADIUS);
      if (this.yAt(mid) > surfaceY) low = mid;
      else high = mid;
    }
    return high;
  }
}

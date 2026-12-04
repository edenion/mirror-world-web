import type { Track } from '../chart/Track';
import { BIG_JUMP_HEIGHT, ELEVATION_STEP, NORMAL_JUMP_HEIGHT, TILE_SPACING, type KinematicSample } from './Kinematics';

export const TILE_WIDTH = 1.70;
export const PLAYER_SIZE = 0.62;
export const SPIKE_RADIUS = 0.56;
export const SPIKE_HEIGHT = 1.05;
export type DeathReason = 'spike' | 'gap' | 'wall';

const deckReach = (TILE_WIDTH + PLAYER_SIZE) / (2 * TILE_SPACING);
const tipReach = PLAYER_SIZE / (2 * TILE_SPACING);
const coneReach = tipReach + SPIKE_RADIUS / TILE_SPACING;

export class Flight {
  start = 0;
  end = 1;
  big = false;
  impact = Infinity;
  hazard: DeathReason | null = null;
  private fromY = 0;
  private toY = 0;
  private height = 0;
  private takeoff = 0;
  private lift = 0;
  private initialPhase = 0;

  /** start is the scored tile. takeoff is the possibly later instant of the impulse. */
  launch(track: Track, start: number, big: boolean, takeoff = start,
    y = track.tiles[start].elevation * ELEVATION_STEP, phase = 0): void {
    const from = track.tiles[start];
    this.start = start;
    this.takeoff = takeoff;
    this.big = big;
    this.impact = Infinity;
    this.hazard = null;
    this.initialPhase = phase;
    this.fromY = from.elevation * ELEVATION_STEP;
    this.toY = this.fromY;
    this.lift = 0;
    this.end = start;
    if (start === track.lastBeat) return;

    const next = track.tiles[start + 1];
    const vault = big && (from.type === 'spring' || next.type === 'gap' || next.type === 'spike');
    this.end = Math.min(start + (vault ? 2 : 1), track.lastBeat);
    const landing = track.tiles[this.end];
    const climb = from.elevation + (big ? 1 : 0);
    if (landing.type !== 'gap' && landing.elevation <= climb) this.toY = landing.elevation * ELEVATION_STEP;
    this.height = big ? BIG_JUMP_HEIGHT : Math.min(NORMAL_JUMP_HEIGHT, ELEVATION_STEP * 0.6);
    this.lift = y - this.floorAt(takeoff);

    for (let i = start + 1; i <= this.end; i++) {
      const tile = track.tiles[i];
      if (tile.type === 'gap') continue;
      const base = tile.elevation * ELEVATION_STEP;
      const edge = Math.max(takeoff, i - deckReach);
      if (tile.elevation > climb || (base > this.fromY && this.yAt(edge) < base)) {
        this.impact = edge;
        this.hazard = 'wall';
        return;
      }
      if (tile.type === 'spike') {
        const contact = this.spikeContact(i, base);
        if (contact !== Infinity) {
          this.impact = contact;
          this.hazard = 'spike';
          return;
        }
      }
    }
    if (landing.type === 'gap') {
      this.impact = this.end;
      this.hazard = 'gap';
    }
  }

  private floorAt(beat: number): number {
    if (this.toY === this.fromY) return this.fromY;
    // On descents stay above the intervening column until the trailing edge clears it.
    const from = this.toY < this.fromY ? this.end - 1 + deckReach : this.start;
    const t = Math.max(0, (beat - from) / (this.end - from));
    return this.fromY + (this.toY - this.fromY) * t;
  }

  private yAt(beat: number): number {
    if (this.end === this.takeoff) return this.fromY;
    const t = (beat - this.takeoff) / (this.end - this.takeoff);
    return this.floorAt(beat) + (this.lift + 4 * this.height * t) * (1 - t);
  }

  sample(beat: number, out: KinematicSample & { floorY: number }): void {
    const t = this.end === this.takeoff ? 0 : (beat - this.takeoff) / (this.end - this.takeoff);
    out.x = beat * TILE_SPACING;
    out.floorY = this.floorAt(beat);
    out.y = this.yAt(beat);
    out.phase = this.initialPhase + (1 - this.initialPhase) * t;
  }

  private clearance(beat: number, center: number, base: number): number {
    const dx = Math.max(0, Math.abs(beat-center)*TILE_SPACING - PLAYER_SIZE/2);
    return this.yAt(beat) - base - SPIKE_HEIGHT * Math.max(0, 1-dx/SPIKE_RADIUS);
  }

  private spikeContact(center: number, base: number): number {
    // The bottom arc is concave on every linear facet of the expanded cone.
    // Testing the ends of all three facets also catches grazing or rear-face contact.
    let left = Math.max(this.takeoff, center-coneReach);
    if (left > Math.min(this.end, center + coneReach)) return Infinity;
    if (this.clearance(left,center,base) <= 0) return left;
    for (let face = 0; face < 3; face++) {
      const edge = face === 0 ? center-tipReach : face === 1 ? center+tipReach : center+coneReach;
      let right = Math.min(edge, this.end);
      if (right <= left) continue;
      if (this.clearance(right,center,base) <= 0) {
        for (let i = 0; i < 32; i++) {
          const mid = (left+right)/2;
          if (this.clearance(mid,center,base) > 0) left = mid;
          else right = mid;
        }
        return right;
      }
      left = right;
    }
    return Infinity;
  }
}

import type { Track } from '../chart/Track';
import { BIG_JUMP_HEIGHT, CLIMB_JUMP_HEIGHT, ELEVATION_STEP, NORMAL_JUMP_HEIGHT,
  SPRING_JUMP_HEIGHT, TILE_SPACING, type KinematicSample } from './Kinematics';

export const TILE_WIDTH = 1.70;
export const PLAYER_SIZE = 0.62;
export const SPIKE_RADIUS = 0.56;
export const SPIKE_HEIGHT = 1.05;
export type DeathReason = 'spike' | 'gap' | 'wall';

const deckReach = (TILE_WIDTH + PLAYER_SIZE) / (2 * TILE_SPACING);
const tipReach = PLAYER_SIZE / (2 * TILE_SPACING);
const coneReach = tipReach + SPIKE_RADIUS / TILE_SPACING;

// Curvature of the unique downward parabola through both endpoints with the requested apex.
function arcBend(from: number, to: number, peak: number): number {
  return (Math.sqrt(peak - from) + Math.sqrt(peak - to)) ** 2;
}

export class Flight {
  start = 0;
  end = 1;
  impact = Infinity;
  hazard: DeathReason | null = null;
  boostAt = Infinity;
  private impulseY = 0;
  private joinY = 0;
  private firstBend = 0;
  private fromY = 0;
  private toY = 0;
  private descentStart = 0;
  private curvature = 0;
  private takeoff = 0;
  private lift = 0;
  private initialPhase = 0;

  /** start is the scored tile. takeoff is the possibly later instant of the impulse. */
  launch(track: Track, start: number, big: boolean, takeoff = start,
    y = track.tiles[start].elevation * ELEVATION_STEP, phase = 0): void {
    const from = track.tiles[start];
    this.start = start;
    this.takeoff = takeoff;
    this.impact = this.boostAt = Infinity;
    this.hazard = null;
    this.initialPhase = phase;
    this.fromY = from.elevation * ELEVATION_STEP;
    this.toY = this.fromY;
    this.lift = 0;
    this.end = start;
    if (start === track.lastBeat) return;

    const next = track.tiles[start + 1];
    // Choose the landing before checking hazards. An ill-timed flat vault can land on a spike.
    const span = big && next.elevation <= from.elevation ? 2 : 1;
    this.end = Math.min(start + span, track.lastBeat);
    const vault = this.end - start === 2;
    const boosted = vault && from.type === 'spring';
    const climb = from.elevation + (boosted ? 2 : Number(big));
    const landing = track.tiles[this.end];
    if (landing.type !== 'gap' && landing.elevation <= climb) this.toY = landing.elevation * ELEVATION_STEP;

    let peakHeight = from.type === 'spring' ? 1.22 : NORMAL_JUMP_HEIGHT;
    if (big) peakHeight = vault ? BIG_JUMP_HEIGHT : CLIMB_JUMP_HEIGHT;
    if (boosted) peakHeight = SPRING_JUMP_HEIGHT;
    // Solve the parabola through the current feet, the chosen apex, and the landing.
    // On a descent the deck drop is applied separately once the trailing edge is clear.
    const apex = Math.max(y, this.fromY + peakHeight);
    const endHeight = Math.max(this.fromY, this.toY);
    if (boosted) {
      // The spring releases a second impulse in mid-air. Both arcs meet at the identical foot position.
      this.impulseY = y;
      this.joinY = this.fromY + 1.48;
      this.boostAt = takeoff + (this.end - takeoff) * 0.44;
      this.firstBend = arcBend(y, this.joinY, Math.max(y, this.joinY + 0.10));
      this.curvature = arcBend(this.joinY, endHeight, Math.max(apex, this.joinY));
    } else {
      this.curvature = arcBend(y, endHeight, apex);
    }
    // The downhill offset starts at zero on the second impulse, even on a late replan.
    // Also keep the feet above the outgoing deck until its trailing edge clears.
    this.descentStart = Math.max(this.end - 1 + deckReach, boosted ? this.boostAt : start);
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
    const from = this.toY < this.fromY ? this.descentStart : this.start;
    const t = Math.max(0, (beat - from) / (this.end - from));
    return this.fromY + (this.toY - this.fromY) * t;
  }

  private yAt(beat: number): number {
    if (this.end === this.takeoff) return this.fromY;
    if (this.boostAt !== Infinity) {
      if (beat < this.boostAt) {
        const t = (beat - this.takeoff) / (this.boostAt - this.takeoff);
        return this.impulseY + (this.joinY - this.impulseY + this.firstBend * (1 - t)) * t;
      }
      const t = (beat - this.boostAt) / (this.end - this.boostAt);
      const drop = this.toY < this.fromY ? this.floorAt(beat) - this.fromY : 0;
      return this.joinY + (Math.max(this.fromY, this.toY) - this.joinY + this.curvature * (1 - t)) * t + drop;
    }
    const t = (beat - this.takeoff) / (this.end - this.takeoff);
    return this.floorAt(beat) + (this.lift + this.curvature * t) * (1 - t);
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
      // The second impulse starts a new concave arc, so also test that interior boundary.
      if (left < this.boostAt && this.boostAt < right) {
        if (this.clearance(this.boostAt,center,base) <= 0) right = this.boostAt;
        else left = this.boostAt;
      }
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

import type { TileData } from '@schema/chart.schema';
import { ELEVATION_STEP } from './Kinematics';

/** Phase is a delay in song beats. A cycle starts with the spike up or the lift at its lowest. */
export function periodOf(tile: Readonly<TileData>): number {
  return tile.periodBeats ?? (tile.type === 'elevator' ? 4 : 2);
}

export function cycleBeat(tile: Readonly<TileData>, beat: number): number {
  const period = periodOf(tile);
  const t = (beat % period - (tile.phaseBeats ?? 0) % period) % period;
  return t < 0 ? t + period : t;
}

export function spikeUp(tile: Readonly<TileData>, beat: number): boolean {
  return tile.type === 'spike' || (tile.type === 'pulse_spike' && cycleBeat(tile, beat) < periodOf(tile) / 2);
}

/** From zero to one over the last half beat before the next extension. */
export function spikeWarning(tile: Readonly<TileData>, beat: number): number {
  return Math.max(0, 1 - 2 * (periodOf(tile) - cycleBeat(tile, beat)));
}

export function surfaceY(tile: Readonly<TileData>, beat: number): number {
  const base = tile.elevation * ELEVATION_STEP;
  if (tile.type !== 'elevator') return base;
  const phase = cycleBeat(tile, beat) / periodOf(tile);
  return base + 2 * Math.min(phase, 1 - phase) * ELEVATION_STEP;
}

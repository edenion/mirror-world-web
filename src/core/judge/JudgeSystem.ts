import type { AudioClock } from '../clock/AudioClock';
import type { PlayMode } from '@schema/mode.schema';

export type JudgeResult = 'PERFECT' | 'GOOD' | 'MISS';

const GOOD_MS = 90;
export const JUDGE_WINDOW_MS = {
  PERFECT: 45,
  GOOD: GOOD_MS,
  INPUT_BUFFER: GOOD_MS,
} as const;

const hardcore = { PERFECT: 35, GOOD: 70, INPUT_BUFFER: 70 } as const;
export function windowsFor(mode: PlayMode) {
  return mode === 'hardcore' ? hardcore : JUDGE_WINDOW_MS;
}

export function evaluateTimingDelta(deltaMs: number, mode: PlayMode = 'standard'): JudgeResult {
  const abs = Math.abs(deltaMs);
  const limits = windowsFor(mode);
  if (abs <= limits.PERFECT) return 'PERFECT';
  if (abs <= limits.GOOD) return 'GOOD';
  return 'MISS';
}

export function nearestBeat(clock: AudioClock, inputTimeSec: number): number {
  return nearestChartBeat(clock, clock.getCurrentBeat(inputTimeSec), clock.getSongTimeSec(inputTimeSec));
}

export function nearestChartBeat(clock: AudioClock, inputBeat: number, songSec: number): number {
  const beat = Math.max(0, Math.floor(inputBeat));
  // Compare in real milliseconds: tempo may change between the two candidate beats.
  const sincePrevious = Math.abs(songSec - clock.beatToSeconds(beat));
  const untilNext = clock.beatToSeconds(beat + 1) - songSec;
  return sincePrevious <= untilNext ? beat : beat + 1;
}

export function timingDeltaMs(clock: AudioClock, inputTimeSec: number, beat: number): number {
  return Math.round((inputTimeSec - clock.getContextTimeAtBeat(beat)) * 1e9) / 1e6;
}

export function judgeInput(clock: AudioClock, inputTimeSec: number, mode: PlayMode = 'standard'): JudgeResult {
  return evaluateTimingDelta(timingDeltaMs(clock, inputTimeSec, nearestBeat(clock, inputTimeSec)), mode);
}

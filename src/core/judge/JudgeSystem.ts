import type { AudioClock } from '../clock/AudioClock';

export type JudgeResult = 'PERFECT' | 'GOOD' | 'MISS';

const GOOD_MS = 90;
export const JUDGE_WINDOW_MS = {
  PERFECT: 45,
  GOOD: GOOD_MS,
  INPUT_BUFFER: GOOD_MS,
} as const;

export function evaluateTimingDelta(deltaMs: number): JudgeResult {
  const abs = Math.abs(deltaMs);
  if (abs <= JUDGE_WINDOW_MS.PERFECT) return 'PERFECT';
  if (abs <= JUDGE_WINDOW_MS.GOOD) return 'GOOD';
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

export function judgeInput(clock: AudioClock, inputTimeSec: number): JudgeResult {
  return evaluateTimingDelta(timingDeltaMs(clock, inputTimeSec, nearestBeat(clock, inputTimeSec)));
}

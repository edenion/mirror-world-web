export type JudgeResult = 'PERFECT' | 'GOOD' | 'MISS';

export const JUDGE_WINDOW_MS = {
  PERFECT: 45,
  GOOD: 90,
  INPUT_BUFFER: 60,
} as const;

export function evaluateTimingDelta(deltaMs: number): JudgeResult {
  const abs = Math.abs(deltaMs);
  if (abs <= JUDGE_WINDOW_MS.PERFECT) return 'PERFECT';
  if (abs <= JUDGE_WINDOW_MS.GOOD) return 'GOOD';
  return 'MISS';
}

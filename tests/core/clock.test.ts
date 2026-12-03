import { describe, it, expect } from 'vitest';
import { AudioClock } from '@core/clock/AudioClock';
import { evaluateTimingDelta } from '@core/judge/JudgeSystem';

describe('AudioClock & JudgeSystem (M1 Baseline)', () => {
  it('computes exact beat without drift at 120 BPM', () => {
    let fakeTime = 10.0;
    const clock = new AudioClock({ getCurrentTimeSec: () => fakeTime });
    clock.configure(120, 0, 0);
    clock.start(10.0);

    fakeTime = 10.5;
    expect(clock.getCurrentBeat()).toBeCloseTo(1.0, 6);

    fakeTime = 310.0; // 5 minutes later
    expect(clock.getCurrentBeat()).toBeCloseTo(600.0, 6);
  });

  it('evaluates judge windows accurately', () => {
    expect(evaluateTimingDelta(0)).toBe('PERFECT');
    expect(evaluateTimingDelta(-45)).toBe('PERFECT');
    expect(evaluateTimingDelta(60)).toBe('GOOD');
    expect(evaluateTimingDelta(95)).toBe('MISS');
  });
});

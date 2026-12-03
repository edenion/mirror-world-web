import { describe, expect, it } from 'vitest';
import { AudioClock } from '@core/clock/AudioClock';
import { InputRing } from '@core/judge/InputRing';
import { evaluateTimingDelta, judgeInput } from '@core/judge/JudgeSystem';

describe('sub-frame input', () => {
  it.each([
    [0, 'PERFECT'], [-45, 'PERFECT'], [45, 'PERFECT'], [-45.001, 'GOOD'],
    [45.001, 'GOOD'], [-90, 'GOOD'], [90, 'GOOD'], [-90.001, 'MISS'], [90.001, 'MISS'],
  ] as const)('judges %s ms as %s', (delta, result) => {
    expect(evaluateTimingDelta(delta)).toBe(result);
  });

  it('preserves separate inputs in one slow frame, including an inclusive window boundary', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 82.13 });
    clock.start(81);
    const inputs = new InputRing();
    inputs.push(81.955);
    inputs.push(82.0451);
    expect(judgeInput(clock, inputs.shift()!)).toBe('PERFECT');
    expect(judgeInput(clock, inputs.shift()!)).toBe('GOOD');
    expect(judgeInput(clock, 82.13)).toBe('MISS');
  });

  it('judges early taps against the first real pulse during pre-roll', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
    clock.start(1);
    expect(judgeInput(clock, 0.5)).toBe('MISS');
    expect(judgeInput(clock, 0.91)).toBe('GOOD');
    expect(judgeInput(clock, 0.955)).toBe('PERFECT');
  });

  it('finds the closest beat in wall-clock milliseconds across a fractional tempo change', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
    clock.configure(600, 0, 0, [{ beat: 0.75, bpm: 60 }]);
    clock.start(0);
    expect(clock.getCurrentBeat(0.08)).toBeGreaterThan(0.75);
    expect(judgeInput(clock, 0.08)).toBe('GOOD'); // 80 ms from beat 0, 245 ms from beat 1
    clock.start(0, 2);
    expect(judgeInput(clock, 0.04)).toBe('PERFECT');
  });

  it('retains FIFO order, wraps in place and drops only the oldest input on overflow', () => {
    const inputs = new InputRing(2);
    expect(inputs.shift()).toBeUndefined();
    inputs.push(0);
    inputs.push(1);
    expect(inputs.shift()).toBe(0);
    inputs.push(2);
    inputs.push(3);
    expect(inputs.shift()).toBe(2);
    expect(inputs.shift()).toBe(3);
    expect(inputs.shift()).toBeUndefined();
    expect(() => new InputRing(0)).toThrow(RangeError);
    expect(() => new InputRing(1.5)).toThrow(RangeError);
  });
});

import { describe, it, expect } from 'vitest';
import { AudioClock } from '@core/clock/AudioClock';

describe('AudioClock', () => {
  it('lands on every sample-aligned pulse for five minutes, including after dropped frames', () => {
    let fakeTime = 10;
    const clock = new AudioClock({ getCurrentTimeSec: () => fakeTime });
    clock.configure(120, 0, 0);
    clock.start();
    const sampleRate = 44100;
    for (let beat = 0; beat <= 600; beat++) {
      fakeTime = 10 + beat * (sampleRate / 2) / sampleRate;
      expect(clock.getCurrentBeat()).toBe(beat);
      expect(clock.getContextTimeAtBeat(beat)).toBe(fakeTime);
    }
    fakeTime += 3.125;
    expect(clock.getCurrentBeat()).toBe(606.25);
  });

  it('anchors at graph time and reads output time, with chart and user offsets applied once', () => {
    let outputTime = 9.98;
    const clock = new AudioClock({ getCurrentTimeSec: () => 10, getOutputTimeSec: () => outputTime });
    clock.configure(120, 100, -20);
    expect(clock.getSongTimeSec()).toBe(0);
    clock.start(undefined, 1.5);
    expect(clock.getSongTimeSec()).toBeCloseTo(-0.11);
    outputTime = 11;
    expect(clock.getCurrentBeat()).toBeCloseTo(2.84);
    expect(clock.getCurrentBeat(10.2)).toBeCloseTo(0.44);
    expect(clock.getContextTimeAtBeat(2.84)).toBeCloseTo(11);
    clock.stop();
    expect(clock.getCurrentBeat()).toBe(0);
    clock.start(12);
    expect(clock.getSongTimeSec(12)).toBeCloseTo(-0.08);
    expect(clock.getSongTimeSec(13)).toBeCloseTo(0.92);
  });

  it('converts both ways across unsorted, fractional and duplicate tempo changes', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
    const points = [{ beat: 4.5, bpm: 240 }, { beat: 0, bpm: 60 }, { beat: 2, bpm: 180 }, { beat: 2, bpm: 120 }];
    clock.configure(90, 0, 0, points);
    expect(points[0].beat).toBe(4.5);
    expect(clock.tempoSegments).toEqual([
      { beat: 0, bpm: 60, timeSec: 0 }, { beat: 2, bpm: 120, timeSec: 2 },
      { beat: 4.5, bpm: 240, timeSec: 3.25 },
    ]);
    for (const [beat, seconds] of [[-1, -1], [0, 0], [1.99, 1.99], [2, 2], [4, 3], [4.5, 3.25], [5.5, 3.5]]) {
      expect(clock.secondsToBeat(seconds)).toBeCloseTo(beat, 12);
      expect(clock.beatToSeconds(beat)).toBeCloseTo(seconds, 12);
    }
    clock.configure(150, 0);
    expect(clock.beatToSeconds(5)).toBe(2);
  });

  it('uses initial BPM up to the first change and preserves a good configuration on error', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
    clock.configure(120, 0, 0, [{ beat: 8, bpm: 100 }]);
    expect(() => clock.configure(0, 0)).toThrow(RangeError);
    expect(() => clock.configure(120, Infinity)).toThrow(RangeError);
    expect(() => clock.configure(120, 0, NaN)).toThrow(RangeError);
    expect(() => clock.configure(120, 0, 0, [{ beat: -1, bpm: 100 }])).toThrow(RangeError);
    expect(() => clock.configure(120, 0, 0, [{ beat: Infinity, bpm: 100 }])).toThrow(RangeError);
    expect(() => clock.configure(120, 0, 0, [{ beat: 4, bpm: NaN }])).toThrow(RangeError);
    expect(() => clock.start(0, -1)).toThrow(RangeError);
    expect(() => clock.start(NaN)).toThrow(RangeError);
    expect(clock.beatToSeconds(9)).toBeCloseTo(4.6);
  });
});

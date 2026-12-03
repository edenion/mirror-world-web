import { describe, expect, it } from 'vitest';
import { AudioClock } from '@core/clock/AudioClock';
import { TapCalibration } from '@core/clock/TapCalibration';

describe('120 BPM output-clock calibration', () => {
  const series = (ms: number[]) => {
    const taps = new TapCalibration();
    taps.start(12.5);
    ms.forEach((value,i) => expect(taps.tap(12.5 + i/2 + value/1000)).toBe(true));
    return taps;
  };
  it('averages the inliers, ignoring a single off-beat tap', () => {
    const taps = series([39,41,40,42,38,40,160,40]);
    expect(taps).toMatchObject({count:8,kept:7,offsetMs:40});
    expect(taps.tap(32)).toBe(false);
  });
  it('keeps signed early taps, clamps either end and detects an inconsistent series', () => {
    expect(series([-72,-68,-70,-69,-71,-70,-68,-72]).offsetMs).toBe(-70);
    expect(series(Array(8).fill(218)).offsetMs).toBe(200);
    expect(series(Array(8).fill(-225)).offsetMs).toBe(-200);
    expect(series([-220,-160,-90,-30,40,100,170,225]).kept).toBeLessThan(5);
  });
  it('ignores repeated/pre-roll taps and starts a new series after a missed pulse', () => {
    const c = new TapCalibration(); c.start(2);
    expect(c.tap(NaN)).toBe(false); expect(c.tap(1.4)).toBe(false);
    expect(c.tap(2)).toBe(true); expect(c.tap(2.01)).toBe(false);
    expect(c.tap(3.5)).toBe(true); expect(c.count).toBe(1);
    c.start(10); expect(c.count).toBe(0); expect(c.phase(10.25)).toBe(0.5);
  });
  it('applies manual correction immediately without rebuilding the tempo map', () => {
    const c = new AudioClock({ getCurrentTimeSec: () => 20 });
    c.configure(120,100,0,[{beat:1,bpm:150}]); c.start(20);
    const segments = c.tempoSegments;
    c.setUserOffsetMs(50); expect(c.getCurrentBeat(20.65)).toBeCloseTo(1);
    c.setUserOffsetMs(-50); expect(c.getCurrentBeat(20.65)).toBeCloseTo(1.25);
    expect(c.tempoSegments).toBe(segments);
    expect(()=>c.setUserOffsetMs(Infinity)).toThrow(); expect(c.userOffsetMs).toBe(-50);
  });
});

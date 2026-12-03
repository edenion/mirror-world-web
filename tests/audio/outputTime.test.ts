import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@audio/AudioManager';

// Only the device clock is simulated. Both DOM events and frames go through
// the same production timestamp adapter used by the game.
function device(getOutputTimestamp?: () => { contextTime: number; performanceTime: number }) {
  const ctx = {
    state: 'running', currentTime: 4, sampleRate: 48000, baseLatency: 0.01, outputLatency: 0.03,
    getOutputTimestamp, resume: vi.fn(), close: vi.fn(),
    createBuffer: (_channels: number, frames: number) => ({
      getChannelData: () => new Float32Array(frames),
    }),
  };
  vi.stubGlobal('window', {
    AudioContext: class { constructor() { return ctx; } },
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  vi.spyOn(performance, 'now').mockReturnValue(10000);
  return ctx;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('audible time mapping', () => {
  it('projects the frame and two earlier events from one hardware anchor', async () => {
    const timestamp = vi.fn(() => ({ contextTime: 3.92, performanceTime: 9980 }));
    const ctx = device(timestamp);
    const audio = new AudioManager();
    const unlocking = audio.unlock();
    expect(ctx.resume).toHaveBeenCalledOnce();
    await unlocking;
    expect(audio.getCurrentTimeSec()).toBe(4);
    expect(audio.getOutputTimeSec()).toBeCloseTo(3.94, 12);
    expect(audio.getOutputTimeSec(9950)).toBeCloseTo(3.89, 12);
    expect(audio.getOutputTimeSec(9951)).toBeCloseTo(3.891, 12);
    expect(timestamp).toHaveBeenCalledOnce();
    audio.dispose();
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it('falls back for a WebKit timestamp in the future, even after its reported time passes', async () => {
    const ctx = device(() => ({ contextTime: 3.99, performanceTime: 10150 }));
    const audio = new AudioManager();
    await audio.unlock();
    expect(audio.getOutputTimeSec()).toBeCloseTo(3.96, 12);
    vi.mocked(performance.now).mockReturnValue(10200);
    ctx.currentTime += 0.2;
    expect(audio.getOutputTimeSec(10190)).toBeCloseTo(4.15, 12);
    audio.dispose();
  });

  it.each([undefined, () => ({ contextTime: 0, performanceTime: 0 })])(
    'uses device latency and the original event age while a hardware anchor is unavailable',
    async (timestamp) => {
      const ctx = device(timestamp);
      const audio = new AudioManager();
      await audio.unlock();
      expect(audio.getOutputTimeSec()).toBeCloseTo(3.96, 12);
      expect(audio.getOutputTimeSec(9949)).toBeCloseTo(3.909, 12);
      ctx.state = 'suspended';
      expect(audio.getOutputTimeSec(9949)).toBeCloseTo(3.96, 12);
      audio.dispose();
    }
  );
});

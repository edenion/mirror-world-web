import type { ClockSource } from '@core/clock/AudioClock';

/**
 * Web Audio API 封装与音频解码缓存池
 */
export class AudioManager implements ClockSource {
  private ctx: AudioContext | null = null;

  public async unlock(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public getCurrentTimeSec(): number {
    if (!this.ctx) return 0;
    return this.ctx.currentTime;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }
}

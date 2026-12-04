import type { AudioClock, ClockSource, TempoSegment } from '@core/clock/AudioClock';
import type { Track } from '@core/chart/Track';
import { LevelAudio } from './LevelAudio';

function synthesizeClick(ctx: AudioContext, durationSec: number, frequency: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * durationSec), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const pulseFrames = Math.min(samples.length, Math.round(ctx.sampleRate * 0.05));
  for (let i = 0; i < pulseFrames; i++) {
    const t = i / ctx.sampleRate;
    samples[i] = 0.30 * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-110 * t);
  }
  return buffer;
}

export class AudioManager implements ClockSource {
  private level: LevelAudio | null = null;
  private ctx: AudioContext | null = null;
  private beatBuffer: AudioBuffer | null = null;
  private clickBuffer: AudioBuffer | null = null;
  private readonly loops: AudioBufferSourceNode[] = [];
  private outputContextSec = 0;
  private outputPerformanceMs = 0;
  private refreshTimer?: number;

  public async unlock(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('浏览器不支持 Web Audio。');
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx.onstatechange = this.refreshOutputTimestamp;
    }
    // Invoke resume inside the initiating gesture, before any other await.
    await this.ctx.resume();
    this.beatBuffer ??= synthesizeClick(this.ctx, 1, 660);
    this.clickBuffer ??= synthesizeClick(this.ctx, 0.05, 440);
    this.refreshOutputTimestamp();
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public async decodeUrl(url: string): Promise<AudioBuffer> {
    if (!this.ctx) throw new Error('请先启动音频。');
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法读取音频：' + url);
    return this.ctx.decodeAudioData(await response.arrayBuffer());
  }

  public prepareLevel(clock: AudioClock, track: Track, song?: AudioBuffer, offsetSec = 0, bufferOrigin?: number): LevelAudio {
    if (!this.ctx) throw new Error('请先启动音频。');
    this.level?.dispose();
    this.level = new LevelAudio(this.ctx, clock, track.tiles, song, offsetSec, bufferOrigin, track.data.meta.audioUrl);
    return this.level;
  }

  public getCurrentTimeSec(): number {
    return this.ctx?.currentTime ?? 0;
  }

  // Web Audio allocates a dictionary for getOutputTimestamp(). Refresh it off
  // the render path. The timer only refreshes the hardware anchor, never a beat.
  private readonly refreshOutputTimestamp = (): void => {
    window.clearTimeout(this.refreshTimer);
    this.outputPerformanceMs = 0;
    if (this.ctx?.state !== 'running' || !this.ctx.getOutputTimestamp) return;
    const stamp = this.ctx.getOutputTimestamp();
    const at = stamp.performanceTime ?? 0;
    const contextSec = stamp.contextTime ?? NaN;
    const ageMs = performance.now() - at;
    // A few WebKit audio backends return a performanceTime in a different time domain.
    // Reject it at capture time so it cannot appear valid later in this refresh cycle.
    if (at > 0 && ageMs >= -2 && ageMs < 1000 && Number.isFinite(contextSec)) {
      this.outputContextSec = contextSec;
      this.outputPerformanceMs = at;
    }
    this.refreshTimer = window.setTimeout(this.refreshOutputTimestamp, 250);
  };

  /** Both presentation and raw DOM input use the same audible context timeline. */
  public getOutputTimeSec(eventTimeMs?: number): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    const current = ctx.currentTime;
    const nowMs = performance.now();
    const sampleMs = eventTimeMs ?? nowMs;
    const anchorMs = this.outputPerformanceMs;
    if (ctx.state === 'running' && anchorMs > 0 && nowMs - anchorMs < 1000) {
      return Math.max(0, Math.min(current, this.outputContextSec + (sampleMs - anchorMs) / 1000));
    }
    const latency = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    const elapsed = ctx.state === 'running' ? (sampleMs - nowMs) / 1000 : 0;
    return Math.max(0, Math.min(current, current - latency + elapsed));
  }

  public startMetronome(firstBeatSec: number, segments: readonly TempoSegment[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.beatBuffer) throw new Error('请先启动音频。');
    this.stopMetronome();
    // One second of PCM contains exactly one pulse. At 120 BPM playbackRate
    // is exactly 2. The audio device loops it even while the main thread stalls.
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const source = ctx.createBufferSource();
      source.buffer = this.beatBuffer;
      source.loop = true;
      source.playbackRate.value = segment.bpm / 60;
      source.connect(ctx.destination);
      source.start(firstBeatSec + segment.timeSec, segment.beat % 1);
      const next = segments[i + 1];
      if (next) source.stop(firstBeatSec + next.timeSec);
      this.loops.push(source);
    }
  }

  public playClick(): void {
    if (!this.ctx || !this.clickBuffer) return;
    // Buffer sources are single-use. Only create one on an actual input event.
    const source = this.ctx.createBufferSource();
    source.buffer = this.clickBuffer;
    source.connect(this.ctx.destination);
    source.start();
  }

  public stopMetronome(): void {
    for (const source of this.loops) {
      source.stop();
      source.disconnect();
    }
    this.loops.length = 0;
  }

  public releaseLevel(): void {
    this.level?.dispose();
    this.level = null;
  }

  public dispose(): void {
    this.releaseLevel();
    this.stopMetronome();
    window.clearTimeout(this.refreshTimer);
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close();
      this.ctx = null;
    }
    this.beatBuffer = null;
    this.clickBuffer = null;
  }
}

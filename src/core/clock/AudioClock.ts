export interface ClockSource {
  getCurrentTimeSec(): number;
}

/**
 * 音频高精度时钟：系统的唯一时间真理来源 (Single Source of Truth)
 * 严禁依赖 requestAnimationFrame 累加时间
 */
export class AudioClock {
  private startTimeSec = 0;
  private playbackRate = 1.0;
  private userOffsetSec = 0;
  private chartOffsetSec = 0;
  private bpm = 120;
  private isRunning = false;

  constructor(private readonly source: ClockSource) {}

  public configure(bpm: number, chartOffsetMs: number, userOffsetMs = 0): void {
    this.bpm = bpm;
    this.chartOffsetSec = chartOffsetMs / 1000;
    this.userOffsetSec = userOffsetMs / 1000;
  }

  public start(startAtSec?: number): void {
    this.startTimeSec = startAtSec ?? this.source.getCurrentTimeSec();
    this.isRunning = true;
  }

  public stop(): void {
    this.isRunning = false;
  }

  public getSongTimeSec(): number {
    if (!this.isRunning) return 0;
    const rawElapsed = (this.source.getCurrentTimeSec() - this.startTimeSec) * this.playbackRate;
    return rawElapsed - this.chartOffsetSec - this.userOffsetSec;
  }

  public getCurrentBeat(): number {
    const songTimeSec = this.getSongTimeSec();
    const secPerBeat = 60 / this.bpm;
    return songTimeSec / secPerBeat;
  }
}

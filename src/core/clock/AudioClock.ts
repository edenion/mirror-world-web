export interface ClockSource {
  /** Audio graph time, used to schedule a start. */
  getCurrentTimeSec(): number;
  /** Context time of the sample at the output device, used for presentation. */
  getOutputTimeSec?(): number;
}

export interface TimingPoint {
  readonly beat: number;
  readonly bpm: number;
}

export interface TempoSegment extends TimingPoint {
  /** Seconds from beat zero, before chart or user offsets. */
  readonly timeSec: number;
}

function requirePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(name);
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
  private segments: TempoSegment[] = [{ beat: 0, bpm: 120, timeSec: 0 }];
  private isRunning = false;

  constructor(private readonly source: ClockSource) {}

  public get tempoSegments(): readonly TempoSegment[] {
    return this.segments;
  }

  public get rate(): number { return this.playbackRate; }
  public secondsPerBeatAt(beat: number): number { return 60 / this.segmentAt(beat,'beat').bpm; }
  public get userOffsetMs(): number { return this.userOffsetSec * 1000; }
  public setUserOffsetMs(ms: number): void {
    if (!Number.isFinite(ms)) throw new RangeError('userOffsetMs');
    this.userOffsetSec = ms / 1000;
  }

  public configure(
    bpm: number,
    chartOffsetMs: number,
    userOffsetMs = 0,
    timingPoints: readonly TimingPoint[] = []
  ): void {
    requirePositive(bpm, 'bpm');
    if (!Number.isFinite(chartOffsetMs) || !Number.isFinite(userOffsetMs)) {
      throw new RangeError('offsetMs');
    }
    const segments: TempoSegment[] = [{ beat: 0, bpm, timeSec: 0 }];
    // Stable sort: the last entry at the same beat takes effect, including beat zero.
    for (const point of timingPoints.slice().sort((a, b) => a.beat - b.beat)) {
      requirePositive(point.bpm, 'timingPoints.bpm');
      if (!Number.isFinite(point.beat) || point.beat < 0) throw new RangeError('timingPoints.beat');
      const previous = segments[segments.length - 1];
      const timeSec = previous.timeSec + (point.beat - previous.beat) * 60 / previous.bpm;
      const index = point.beat === previous.beat ? segments.length - 1 : segments.length;
      segments[index] = { beat: point.beat, bpm: point.bpm, timeSec };
    }
    this.segments = segments;
    this.chartOffsetSec = chartOffsetMs / 1000;
    this.userOffsetSec = userOffsetMs / 1000;
  }

  public start(startAtSec = this.source.getCurrentTimeSec(), playbackRate = 1): void {
    requirePositive(playbackRate, 'playbackRate');
    if (!Number.isFinite(startAtSec)) throw new RangeError('startAtSec');
    this.startTimeSec = startAtSec;
    this.playbackRate = playbackRate;
    this.isRunning = true;
  }

  public stop(): void {
    this.isRunning = false;
  }

  public getSongTimeSec(contextTimeSec?: number): number {
    if (!this.isRunning) return 0;
    const time = contextTimeSec ?? this.source.getOutputTimeSec?.() ?? this.source.getCurrentTimeSec();
    const rawElapsed = (time - this.startTimeSec) * this.playbackRate;
    return rawElapsed - this.chartOffsetSec - this.userOffsetSec;
  }

  public getCurrentBeat(contextTimeSec?: number): number {
    // Normalize sub-nanobeat cancellation when the same audio position has a different context epoch.
    return Math.round(this.secondsToBeat(this.getSongTimeSec(contextTimeSec)) * 1e9) / 1e9;
  }

  public getContextTimeAtBeat(beat: number): number {
    const elapsed = this.beatToSeconds(beat) + this.chartOffsetSec + this.userOffsetSec;
    return this.startTimeSec + elapsed / this.playbackRate;
  }

  public secondsToBeat(seconds: number): number {
    const segment = this.segmentAt(seconds, 'timeSec');
    return segment.beat + (seconds - segment.timeSec) * segment.bpm / 60;
  }

  public beatToSeconds(beat: number): number {
    const segment = this.segmentAt(beat, 'beat');
    return segment.timeSec + (beat - segment.beat) * 60 / segment.bpm;
  }

  private segmentAt(value: number, key: 'beat' | 'timeSec'): TempoSegment {
    let low = 0;
    let high = this.segments.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      const segment = this.segments[mid];
      const boundary = key === 'beat' ? segment.beat : segment.timeSec;
      if (boundary <= value) low = mid;
      else high = mid;
    }
    return this.segments[low];
  }
}

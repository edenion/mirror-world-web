import { AudioManager } from '@audio/AudioManager';
import { compose, synthOrigin } from '@audio/LevelAudio';
import { AudioClock } from '@core/clock/AudioClock';
import type { ChartData } from '@schema/chart.schema';

export interface Peaks { low: Float32Array; high: Float32Array; perSecond: number }
function waveform(buffer: AudioBuffer): Peaks {
  const stride = 128;
  const length = Math.ceil(buffer.length / stride);
  const low = new Float32Array(length), high = new Float32Array(length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      const bin = Math.floor(i / stride);
      if (samples[i] < low[bin]) low[bin] = samples[i];
      if (samples[i] > high[bin]) high[bin] = samples[i];
    }
  }
  return { low, high, perSecond: buffer.sampleRate / stride };
}

export class Transport {
  readonly audio = new AudioManager();
  readonly clock = new AudioClock(this.audio);
  private readonly offline = new OfflineAudioContext(1, 1, 24000);
  private source?: AudioBufferSourceNode;
  private revision = 0;
  private held = 0;
  private fileUrl = '';
  private file?: AudioBuffer;
  private filePeaks?: Peaks;
  playing = false;
  rate = 1;
  offset = 0;
  bufferOrigin = 0;
  start = 0;
  end = 1;
  song?: AudioBuffer;
  peaks?: Peaks;

  get position(): number { return this.playing ? this.clock.getSongTimeSec() + this.offset : this.held; }
  positionAt(eventMs: number): number {
    if (!this.playing) return this.held;
    const stamp = eventMs > 1e12 ? eventMs - performance.timeOrigin : eventMs;
    return this.clock.getSongTimeSec(this.audio.getOutputTimeSec(stamp)) + this.offset;
  }
  beatTime(beat: number): number { return this.clock.beatToSeconds(beat) + this.offset; }

  configure(chart: ChartData): void {
    this.pause();
    this.offset = chart.meta.offsetMs / 1000;
    this.clock.configure(chart.meta.bpm, chart.meta.offsetMs, 0, chart.timingPoints);
    const last = chart.tiles.length - 1;
    this.bufferOrigin = chart.meta.audioUrl.startsWith('synth:') ? synthOrigin(this.offset) : 0;
    if (chart.meta.audioUrl.startsWith('synth:')) {
      this.song = compose(this.offline, this.clock, last, this.offset, chart.tiles, chart.meta.audioUrl);
      this.peaks = waveform(this.song);
    } else {
      this.song = this.fileUrl === chart.meta.audioUrl ? this.file : undefined;
      this.peaks = this.song ? this.filePeaks : undefined;
    }
    this.start = Math.min(0, this.offset);
    this.end = Math.max(this.start + 0.5, this.beatTime(last) + 0.35, this.bufferOrigin + (this.song?.duration ?? 0));
    this.seek(this.held);
  }

  async load(file: File): Promise<string> {
    await this.audio.unlock();
    const decoded = await this.audio.getContext()!.decodeAudioData(await file.arrayBuffer());
    this.file = decoded;
    this.filePeaks = waveform(decoded);
    this.fileUrl = './audio/' + encodeURIComponent(file.name);
    return this.fileUrl;
  }
  async resolve(chart: ChartData): Promise<void> {
    await this.audio.unlock();
    if (this.song) return;
    try {
      const url = chart.meta.audioUrl;
      this.file = await this.audio.decodeUrl(url);
      this.filePeaks = waveform(this.file);
      this.fileUrl = url;
      this.configure(chart);
    } catch { throw new Error('请通过「载入音频」选择谱面引用的文件：' + chart.meta.audioUrl); }
  }

  seek(sec: number): void { this.held = Math.min(this.end, Math.max(this.start, sec)); }

  pause(): void {
    this.revision++;
    this.held = Math.min(this.end, this.position);
    this.playing = false;
    this.clock.stop();
    if (this.source) { this.source.stop(); this.source.disconnect(); this.source = undefined; }
  }

  async play(): Promise<void> {
    this.pause();
    const revision = this.revision;
    await this.audio.unlock();
    if (revision !== this.revision || !this.song) return;
    if (this.held >= this.end) this.seek(this.start);
    const ctx = this.audio.getContext()!;
    const when = ctx.currentTime + 0.006;
    const offset = this.held-this.bufferOrigin;
    if (offset < this.song.duration) {
      this.source = ctx.createBufferSource();
      this.source.buffer = this.song;
      this.source.playbackRate.value = this.rate;
      this.source.connect(ctx.destination);
      this.source.start(when + Math.max(0, -offset) / this.rate, Math.max(0, offset));
    }
    this.clock.start(when - this.held / this.rate, this.rate);
    this.playing = true;
  }
}

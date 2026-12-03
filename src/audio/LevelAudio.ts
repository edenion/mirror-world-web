import type { AudioClock } from '@core/clock/AudioClock';
import type { RunCue } from '@core/fsm/GameRun';

function noise(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x80000000 - 1;
  };
}

function voiceSample(rate: number, seconds: number, wave: (t: number) => number): Float32Array {
  const pcm = new Float32Array(Math.ceil(rate * seconds));
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate;
    const fade = Math.min(1, t / 0.003, (pcm.length - 1 - i) / (rate * 0.006));
    pcm[i] = fade * wave(t);
  }
  return pcm;
}

function mix(song: Float32Array, sample: Float32Array, at: number): void {
  const end = Math.min(sample.length, song.length - at);
  for (let i = Math.max(0, -at); i < end; i++) song[at + i] += sample[i];
}

// Compose directly into resident PCM once. All onsets use the same tempo map
// as collisions and rendering, including fractional timing points.
export function compose(ctx: BaseAudioContext, clock: AudioClock, lastBeat: number, offsetSec = 0): AudioBuffer {
  const rate = ctx.sampleRate;
  const song = ctx.createBuffer(1, Math.max(1, Math.ceil((clock.beatToSeconds(lastBeat) + offsetSec + 0.5) * rate)), rate);
  const pcm = song.getChannelData(0);
  const random = noise(17);
  const tau = 2 * Math.PI;
  const kick = voiceSample(rate, 0.24, t => 0.32 * Math.exp(-17*t) * Math.sin(tau*(48*t+2.8*(1-Math.exp(-35*t)))));
  const snare = voiceSample(rate, 0.12, t => (0.17*random()+0.07*Math.sin(tau*185*t))*Math.exp(-29*t));
  const hat = voiceSample(rate, 0.055, t => 0.09 * random() * Math.exp(-75*t));
  const scale = [146.83, 174.61, 196, 220, 261.63, 293.66, 349.23, 392];
  const bass = scale.map(hz => voiceSample(rate, 0.33, t => 0.15*Math.exp(-9*t)*Math.sin(tau*hz*t/2)));
  const keys = scale.map(hz => voiceSample(rate, 0.23, t => 0.14*Math.exp(-14*t)*
    (Math.sin(tau*hz*2*t)+0.22*Math.sin(tau*hz*4*t))));
  const melody = [0, 2, 3, 1, 4, 2, 5, 3];
  for (let beat = 0; beat <= lastBeat; beat++) {
    const at = Math.round((clock.beatToSeconds(beat) + offsetSec) * rate);
    const off = Math.round((clock.beatToSeconds(beat + 0.5) + offsetSec) * rate);
    mix(pcm, kick, at);
    mix(pcm, hat, off);
    if (beat % 2) mix(pcm, snare, at);
    const root = Math.floor(beat / 8) % 3;
    mix(pcm, bass[root], at);
    mix(pcm, keys[melody[beat % 8] + root], beat % 4 === 3 ? off : at);
  }
  return song;
}

function hold(param: AudioParam, now: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
  else {
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
  }
}

const fadeSec = 0.006;

class EffectVoice {
  private readonly source: AudioBufferSourceNode;
  private readonly gain: GainNode;

  constructor(ctx: AudioContext, wave: AudioBuffer) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(ctx.destination);
    this.source = ctx.createBufferSource();
    this.source.buffer = wave;
    this.source.loop = true;
    this.source.connect(this.gain);
    this.source.start();
  }

  public play(now: number, startRate: number, endRate: number, gain: number, duration: number): void {
    const pitch = this.source.playbackRate;
    pitch.cancelScheduledValues(now);
    pitch.setValueAtTime(startRate, now);
    pitch.exponentialRampToValueAtTime(endRate, now + duration * 0.8);
    const level = this.gain.gain;
    hold(level, now);
    level.linearRampToValueAtTime(gain, now + fadeSec);
    level.exponentialRampToValueAtTime(0.0001, now + duration);
    level.linearRampToValueAtTime(0, now + duration + fadeSec);
  }

  public mute(now: number): void {
    hold(this.gain.gain, now);
    this.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
  }

  public dispose(): void {
    this.source.stop();
    this.source.disconnect();
    this.gain.disconnect();
  }
}

export class LevelAudio {
  private readonly song: AudioBuffer;
  private readonly voices: Record<RunCue, EffectVoice>;
  private source: AudioBufferSourceNode | null = null;
  private bus: GainNode | null = null;

  constructor(private readonly ctx: AudioContext, clock: AudioClock, lastBeat: number, song?: AudioBuffer, offsetSec = 0) {
    this.song = song ?? compose(ctx, clock, lastBeat, offsetSec);
    const wave = ctx.createBuffer(1, Math.round(ctx.sampleRate / 220), ctx.sampleRate);
    const samples = wave.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const phase = 2 * Math.PI * i / samples.length;
      samples[i] = 0.8 * Math.sin(phase) + 0.2 * Math.sin(phase * 3);
    }
    const grit = ctx.createBuffer(1, 2048, ctx.sampleRate);
    const random = noise(9);
    const grains = grit.getChannelData(0);
    for (let i = 0; i < grains.length; i++) grains[i] = random();
    this.voices = {
      jump: new EffectVoice(ctx, wave), land: new EffectVoice(ctx, wave),
      perfect: new EffectVoice(ctx, wave), dead: new EffectVoice(ctx, grit), clear: new EffectVoice(ctx, wave),
    };
  }

  public start(when: number, offset: number): void {
    this.silence();
    if (offset >= this.song.duration) return;
    when += Math.max(0, -offset);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0, when);
    bus.gain.linearRampToValueAtTime(0.85, when + fadeSec);
    bus.connect(this.ctx.destination);
    const source = this.ctx.createBufferSource();
    source.buffer = this.song;
    source.connect(bus);
    source.onended = () => { source.disconnect(); bus.disconnect(); };
    source.start(when, Math.max(0, offset));
    this.source = source;
    this.bus = bus;
  }

  public play(cue: RunCue): void {
    const now = this.ctx.currentTime;
    const voice = this.voices[cue];
    switch (cue) {
      case 'land': voice.play(now, 0.7, 0.32, 0.09, 0.055); break;
      case 'jump': voice.play(now, 1.1, 2.6, 0.17, 0.15); break;
      case 'perfect': voice.play(now, 4, 6, 0.12, 0.18); break;
      case 'dead': voice.play(now, 1.6, 0.12, 0.24, 0.28); break;
      case 'clear': voice.play(now, 2, 6, 0.19, 0.58); break;
    }
  }

  public silence(): void {
    const now = this.ctx.currentTime;
    if (this.source && this.bus) {
      hold(this.bus.gain, now);
      this.bus.gain.linearRampToValueAtTime(0, now + fadeSec);
      this.source.stop(now + fadeSec);
      this.source = this.bus = null;
    }
    this.voices.jump.mute(now);
    this.voices.land.mute(now);
    this.voices.perfect.mute(now);
    this.voices.dead.mute(now);
    this.voices.clear.mute(now);
  }

  public dispose(): void {
    this.silence();
    for (const voice of Object.values(this.voices)) voice.dispose();
  }
}

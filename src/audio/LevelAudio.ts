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

function mix(song: AudioBuffer, sample: Float32Array, at: number, gain = 1, pan = 0): void {
  const left = song.getChannelData(0), right = song.getChannelData(1);
  const l = gain * Math.sqrt(1-pan), r = gain * Math.sqrt(1+pan);
  const end = Math.min(sample.length, song.length-at);
  for (let i = 0; i < end; i++) {
    left[at+i] += sample[i]*l;
    right[at+i] += sample[i]*r;
  }
}

// Sample zero of generated PCM can precede file-time zero on a negative-offset chart.
export function synthOrigin(offsetSec: number): number { return Math.min(0, offsetSec); }

const chords = [[50,53,57,64],[46,50,53,57],[48,52,55,62],[45,52,55,61]];
const notes = [0,2,1,3,2,0,3,1];
const hz = (midi: number): number => 440 * 2 ** ((midi-69)/12);

function chordBed(song: AudioBuffer, from: number, end: number, chord: readonly number[], gain: number, sine: Float32Array): void {
  const left = song.getChannelData(0), right = song.getChannelData(1);
  const rate = song.sampleRate, length = Math.min(end,song.length)-from;
  for (const note of chord) {
    const step = hz(note)*sine.length/rate;
    for (let i = 0; i < length; i++) {
      const env = gain * Math.min(1, i/(rate*0.085), (length-i)/(rate*0.16));
      left[from+i] += env*sine[Math.floor(i*step) & 2047];
      right[from+i] += env*sine[Math.floor(i*step*1.002 + 48) & 2047];
    }
  }
}

// Compose directly into resident PCM once. All onsets use the same tempo map
// as collisions and rendering, including fractional timing points.
export function compose(ctx: Pick<BaseAudioContext, 'sampleRate' | 'createBuffer'>, clock: AudioClock, lastBeat: number, offsetSec = 0): AudioBuffer {
  const rate = ctx.sampleRate;
  const first = offsetSec - synthOrigin(offsetSec);
  const frame = (beat: number): number => Math.round((clock.beatToSeconds(beat)+first)*rate);
  const song = ctx.createBuffer(2, frame(lastBeat) + Math.ceil(rate*0.65), rate);
  const random = noise(17);
  const tau = 2 * Math.PI;
  const kick = voiceSample(rate, 0.24, t => 0.32 * Math.exp(-17*t) * Math.sin(tau*(48*t+2.8*(1-Math.exp(-35*t)))));
  const snare = voiceSample(rate, 0.12, t => (0.17*random()+0.07*Math.sin(tau*185*t))*Math.exp(-29*t));
  const hat = voiceSample(rate, 0.055, t => 0.09 * random() * Math.exp(-75*t));
  const sine = Float32Array.from({length:2048}, (_,i) => Math.sin(tau*i/2048));
  const bass = chords.map(chord => voiceSample(rate,0.37,t => {
    const angle = tau*hz(chord[0]-12)*t;
    return 0.16*Math.exp(-7*t)*(Math.sin(angle)+0.28*Math.sin(2*angle));
  }));
  const keys = chords.map(chord => chord.map(note => voiceSample(rate,0.42,t => {
    const angle = tau*hz(note+12)*t;
    return 0.13*Math.exp(-9*t)*(Math.sin(angle+0.45*Math.sin(2*angle))+0.25*Math.exp(-16*t)*Math.sin(4*angle));
  })));
  for (let beat = 0; beat <= lastBeat; beat++) {
    const at = frame(beat), off = frame(beat+0.5);
    const section = Math.floor(beat/16)%4, chord = Math.floor(beat/4)%4;
    if (beat%4 === 0) chordBed(song,at,frame(beat+4),chords[chord], section === 2 ? 0.037 : 0.026,sine);
    mix(song,kick,at,beat%4 === 0 ? 1.18 : 0.92);
    if (beat%2) mix(song,snare,at,section === 0 ? 0.66 : 1,-0.12);
    mix(song,hat,off,section === 2 ? 1.2 : 0.84,beat%2 ? 0.44 : -0.38);
    if (section === 2 || beat%8 === 7) mix(song,hat,frame(beat+0.75),0.6,-0.55);
    mix(song,bass[chord],at);
    if (section%2 || beat%2 === 0) {
      const note = keys[chord][notes[beat%8]];
      mix(song,note,beat%4 === 3 ? off : at,1,beat%2 ? 0.24 : -0.28);
      mix(song,note,frame(beat+0.75),0.22,0.65);
    }
    if (section >= 2 && beat%4 === 2) mix(song,keys[chord][3],off,0.82,0.38);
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
  private readonly count: EffectVoice;
  private readonly shard: EffectVoice;
  private source: AudioBufferSourceNode | null = null;
  private bus: GainNode | null = null;

  constructor(private readonly ctx: AudioContext, clock: AudioClock, lastBeat: number, song?: AudioBuffer,
    offsetSec = 0, private readonly bufferOrigin = song ? 0 : synthOrigin(offsetSec)) {
    this.song = song ?? compose(ctx, clock, lastBeat, offsetSec);
    const wave = ctx.createBuffer(1, Math.round(ctx.sampleRate / 220), ctx.sampleRate);
    const samples = wave.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const phase = 2 * Math.PI * i / samples.length;
      samples[i] = 0.8 * Math.sin(phase) + 0.2 * Math.sin(phase * 3);
    }
    const grit = ctx.createBuffer(1, 2048, ctx.sampleRate);
    const glass = ctx.createBuffer(1,samples.length,ctx.sampleRate);
    const partials = glass.getChannelData(0);
    for (let i = 0; i < partials.length; i++) {
      const p = 2*Math.PI*i/partials.length;
      partials[i] = 0.47*Math.sin(p)+0.33*Math.sin(3*p)+0.12*Math.sin(7*p)+0.08*Math.sin(11*p);
    }
    this.count = new EffectVoice(ctx,glass);
    this.shard = new EffectVoice(ctx,glass);
    const random = noise(9);
    const grains = grit.getChannelData(0);
    for (let i = 0; i < grains.length; i++) grains[i] = random();
    this.voices = {
      jump: new EffectVoice(ctx, wave), land: new EffectVoice(ctx, wave),
      perfect: new EffectVoice(ctx, glass), dead: new EffectVoice(ctx, grit), clear: new EffectVoice(ctx, glass),
    };
  }

  public start(when: number, offset: number, remaining = 0, period = 0.5): void {
    this.silence();
    for (let n = Math.floor(remaining); n >= 1; n--) {
      const pitch = n === 1 ? 5 : 3.3;
      this.count.play(when-n*period,pitch,pitch*0.88,0.27,Math.min(0.085,period*0.45));
    }
    offset -= this.bufferOrigin;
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

  public play(cue: RunCue, now = this.ctx.currentTime): void {
    const voice = this.voices[cue];
    switch (cue) {
      case 'land': voice.play(now, 0.7, 0.32, 0.09, 0.055); break;
      case 'jump': voice.play(now, 1.1, 2.6, 0.17, 0.15); break;
      case 'perfect': voice.play(now, 5.33, 7.99, 0.21, 0.19); break;
      case 'dead':
        voice.play(now, 2.6, 0.12, 0.30, 0.30);
        this.shard.play(now,8.4,1.15,0.21,0.22);
        break;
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
    this.count.mute(now);
    this.shard.mute(now);
  }

  public dispose(): void {
    this.silence();
    for (const voice of Object.values(this.voices)) voice.dispose();
    this.count.dispose();
    this.shard.dispose();
  }
}

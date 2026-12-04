import type { AudioClock } from '@core/clock/AudioClock';
import type { TileData } from '@schema/chart.schema';
import { spikeUp } from '@core/physics/Mechanisms';
import type { RunCue } from '@core/fsm/GameRun';

function noise(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x80000000 - 1;
  };
}

function voiceSample(rate: number, seconds: number, wave: (t: number) => number): Float32Array<ArrayBuffer> {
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

const pulseChords = [[50,53,57,64],[46,50,53,57],[48,52,55,62],[45,52,55,61]];
const driveChords = [[52,55,59,66],[55,59,62,69],[48,55,59,64],[47,54,57,63]];
const driveArpeggio = [0,1,2,3,2,1,3,2];
const spiralChords = [[54,57,61,68],[50,54,57,64],[47,54,57,62],[49,53,56,63]];
const spiralMotif = [3,2,0,1,0,2,3,1];
const notes = [0,2,1,3,2,0,3,1];
// Two-bar call and response in chord tones; gaps leave space for the player's accents.
const chorusHook = [0, 2, -1, 3, 2, 1, 3, -1, 3, 2, 1, -1, 2, 0, 1, 2];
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
export function compose(ctx: Pick<BaseAudioContext, 'sampleRate' | 'createBuffer'>, clock: AudioClock, lastBeat: number,
  offsetSec = 0, tiles?: readonly Readonly<TileData>[], audioUrl = 'synth:mirror-pulse'): AudioBuffer {
  const drive = audioUrl === 'synth:prism-drive';
  const spiral = audioUrl === 'synth:abyss-spiral';
  const chords = spiral ? spiralChords : drive ? driveChords : pulseChords;
  const rate = ctx.sampleRate;
  const first = offsetSec - synthOrigin(offsetSec);
  const frame = (beat: number): number => Math.round((clock.beatToSeconds(beat)+first)*rate);
  const song = ctx.createBuffer(2, frame(lastBeat) + Math.ceil(rate*0.65), rate);
  const random = noise(17);
  const tau = 2 * Math.PI;
  const kick = voiceSample(rate, 0.24, t => 0.32 * Math.exp(-17*t) * Math.sin(tau*(48*t+2.8*(1-Math.exp(-35*t)))));
  const snare = voiceSample(rate, 0.12, t => (0.17*random()+0.07*Math.sin(tau*185*t))*Math.exp(-29*t));
  const hat = voiceSample(rate, 0.055, t => 0.09 * random() * Math.exp(-75*t));
  const accent = new Uint8Array(lastBeat + 1);
  if (tiles) {
    const height = new Int32Array(lastBeat + 1);
    for (const tile of tiles) height[tile.beat] = tile.elevation;
    for (const tile of tiles) {
      if (spikeUp(tile,tile.beat) || tile.type === 'gap' || tile.elevation > height[Math.max(0, tile.beat - 1)]) {
        accent[tile.beat] |= 2;
        if (tile.beat > 0) accent[tile.beat - 1] |= 1;
      }
      if (tile.type === 'spring') accent[tile.beat] |= 1;
    }
  }
  const clave = voiceSample(rate, 0.10, t => Math.exp(-47*t) *
    (0.16*Math.sin(tau*790*t) + 0.12*Math.sin(tau*1240*t)));
  const tom = voiceSample(rate, 0.18, t => 0.23*Math.exp(-18*t)*Math.sin(tau*(92*t+1.9*(1-Math.exp(-36*t)))));
  const sine = Float32Array.from({length:2048}, (_,i) => Math.sin(tau*i/2048));
  const bass = chords.map(chord => [chord[0]-12, chord[2]-12, chord[0]].map(note => voiceSample(rate,0.34,t => {
    const p = tau*hz(note)*t, attack = Math.min(1, t*130);
    return 0.21*attack*Math.exp(-9*t)*(Math.sin(p) + 0.38*Math.exp(-9*t)*Math.sin(2*p) + 0.18*ring(t,hz(note)*3,18));
  })));
  const lead = chords.map(chord => chord.map(note => voiceSample(rate,0.43,t => {
    const p = tau*hz(note+12)*t + 0.045*Math.sin(tau*5.5*t);
    return 0.15*Math.min(1,t*85)*Math.exp(-7*t)*(Math.sin(p+0.8*Math.exp(-18*t)*Math.sin(2*p))
      + 0.29*Math.sin(2*p) + 0.16*Math.sin(3*p));
  })));
  const shaker = voiceSample(rate,0.115,t => 0.11*random()*Math.exp(-28*t)*Math.min(1,t*85));
  const keys = chords.map(chord => chord.map(note => voiceSample(rate,0.42,t => {
    const angle = tau*hz(note+12)*t;
    return 0.13*Math.exp(-9*t)*(Math.sin(angle+0.45*Math.sin(2*angle))+0.25*Math.exp(-16*t)*Math.sin(4*angle));
  })));
  for (let beat = 0; beat <= lastBeat; beat++) {
    const at = frame(beat), off = frame(beat+0.5);
    const section = Math.floor(beat/16)%4, chord = Math.floor(beat/4)%4;
    if (beat%4 === 0) chordBed(song,at,frame(beat+4),chords[chord], section === 2 ? 0.037 : 0.026,sine);
    mix(song,kick,at,beat%4 === 0 ? 1.18 : 0.92);
    if (accent[beat] & 1) mix(song,clave,at,1,-0.16);
    if (accent[beat] & 2) mix(song,tom,at,1,0.12);
    if (beat%2) mix(song,snare,at,section === 0 ? 0.66 : 1,-0.12);
    mix(song,hat,off,section === 2 ? 1.2 : 0.84,beat%2 ? 0.44 : -0.38);
    if (section === 2 || beat%8 === 7) mix(song,hat,frame(beat+0.75),0.6,-0.55);
    const barBeat = beat % 4;
    if (barBeat !== 3 || section === 0) mix(song,bass[chord][0],at,barBeat === 0 ? 1.10 : 0.85);
    if (barBeat === 1 || barBeat === 3) {
      mix(song,bass[chord][barBeat === 3 ? 1 : 2],frame(beat+(barBeat === 3 ? 0.75 : 0.5)),0.78);
    }
    if (section === 2 || (section === 3 && beat%8 < 4)) {
      const degree = chorusHook[beat%16];
      if (degree >= 0) {
        const onset = beat + (barBeat === 1 ? 0.5 : 0);
        mix(song,lead[chord][degree],frame(onset),1.12,-0.19);
        mix(song,lead[chord][degree],frame(onset+0.375),0.30,0.62);
      }
      mix(song,shaker,frame(beat+0.75),0.68,0.58);
    }
    if (beat%8 === 7) {
      mix(song,tom,off,0.65,-0.28);
      mix(song,snare,frame(beat+0.75),0.72,0.30);
      if (beat%16 === 15) mix(song,snare,frame(beat+0.875),0.91,0.50);
    }
    if (spiral) {
      const note = keys[chord][spiralMotif[beat % 8]];
      mix(song,note,frame(beat + 0.25),0.9,-0.32);
      mix(song,note,frame(beat + 0.625),0.43,0.52);
      if (barBeat % 2 === 0) mix(song,bass[chord][1],off,0.76);
    } else if (drive) {
      // Short offbeat arpeggios answer the kick. Change register halfway through each bar.
      const step = (beat*2)%driveArpeggio.length;
      mix(song,keys[chord][driveArpeggio[step]],frame(beat+0.25),0.82,-0.26);
      mix(song,keys[chord][driveArpeggio[step+1]],off,0.70,0.30);
      if (barBeat === 2) mix(song,bass[chord][1],frame(beat+0.75),0.70,-0.10);
    } else if (section%2 || beat%2 === 0) {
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

// A permanent sample reader per instrument. Driving the shaper from -1 to +1
// reads its baked PCM once; a silent endpoint can stay connected between hits.
class EffectVoice {
  private readonly cursor: ConstantSourceNode;
  private readonly sampler: WaveShaperNode;
  private readonly level: GainNode;

  constructor(ctx: AudioContext, output: AudioNode, private readonly duration: number, wave: (t: number) => number) {
    this.cursor = ctx.createConstantSource();
    this.cursor.offset.value = 1;
    this.sampler = ctx.createWaveShaper();
    this.sampler.curve = voiceSample(ctx.sampleRate, duration, wave);
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.cursor.connect(this.sampler).connect(this.level).connect(output);
    this.cursor.start();
  }

  public play(when: number, rate = 1): void {
    const position = this.cursor.offset, level = this.level.gain;
    position.cancelScheduledValues(when);
    position.setValueAtTime(-1, when);
    position.linearRampToValueAtTime(1, when + this.duration / rate);
    level.cancelScheduledValues(when);
    level.setValueAtTime(1, when);
  }

  public mute(now: number): void {
    hold(this.level.gain, now);
    this.level.gain.linearRampToValueAtTime(0, now + fadeSec);
    hold(this.cursor.offset, now);
    this.cursor.offset.setValueAtTime(1, now + fadeSec);
  }

  public dispose(): void {
    this.cursor.stop();
    this.cursor.disconnect();
    this.sampler.disconnect();
    this.level.disconnect();
  }
}

const tau = 2 * Math.PI;
const perfectRates = [1, 1.1225, 1.2599, 1.4983];
function ring(t: number, hz: number, damping: number): number {
  return t < 0 ? 0 : Math.exp(-damping*t) * Math.sin(tau*hz*t);
}

export class LevelAudio {
  private readonly song: AudioBuffer;
  private readonly mix: GainNode;
  private readonly limiter: WaveShaperNode;
  private readonly voices: Record<RunCue, EffectVoice>;
  private readonly count: EffectVoice;
  private readonly downbeat: EffectVoice;
  private source: AudioBufferSourceNode | null = null;
  private bus: GainNode | null = null;

  constructor(private readonly ctx: AudioContext, clock: AudioClock, tiles: readonly Readonly<TileData>[], song?: AudioBuffer,
    offsetSec = 0, private readonly bufferOrigin = song ? 0 : synthOrigin(offsetSec), audioUrl?: string) {
    this.song = song ?? compose(ctx, clock, tiles.length - 1, offsetSec, tiles, audioUrl);
    // A memoryless soft knee leaves the transient on its scheduled sample, even on stacked hits.
    this.mix = ctx.createGain();
    this.mix.gain.value = 0.5;
    this.limiter = ctx.createWaveShaper();
    this.limiter.curve = Float32Array.from({length:2049}, (_,i) => {
      const v = i/512 - 2, a = Math.abs(v);
      return a <= 0.78 ? v : Math.sign(v)*(0.78 + 0.20*(1-Math.exp(-(a-0.78)/0.20)));
    });
    this.mix.connect(this.limiter).connect(ctx.destination);
    const grain = noise(37);
    this.count = new EffectVoice(ctx, this.mix, 0.12, t => 0.22*ring(t, 410, 39) + 0.16*ring(t, 960, 65)
      + 0.11*Math.exp(-102*t)*grain());
    this.downbeat = new EffectVoice(ctx, this.mix, 0.19, t => 0.30*Math.exp(-23*t)*Math.sin(tau*(86*t + 1.6*(1-Math.exp(-45*t))))
      + 0.18*ring(t, 1320, 48));
    this.voices = {
      crumble: new EffectVoice(ctx, this.mix, 0.23, t => 0.16*grain()*Math.exp(-43*t)
        + 0.11*ring(t, 1650, 32) + 0.09*ring(t-0.035, 930, 26)),
      land: new EffectVoice(ctx, this.mix, 0.22, t => {
        const skin = tau*(62*t + 2.2*(1-Math.exp(-51*t)));
        return 0.32*Math.exp(-20*t)*Math.sin(skin) + 0.14*Math.exp(-29*t)*Math.sin(2*skin)
          + 0.09*ring(t-0.012, 264, 44) + 0.055*grain()*Math.exp(-100*t);
      }),
      jump: new EffectVoice(ctx, this.mix, 0.26, t => {
        const pluck = tau*(294*t - 2.4*(1-Math.exp(-46*t)));
        return Math.exp(-14*t)*(0.21*Math.sin(pluck) + 0.11*Math.sin(1.5*pluck))
          + 0.11*ring(t-0.018, 587, 23) + 0.055*ring(t, 1760, 70);
      }),
      perfect: new EffectVoice(ctx, this.mix, 0.33, t => 0.15*ring(t, 587, 18)
        + 0.11*ring(t-0.009, 698, 17) + 0.13*ring(t-0.015, 880, 16) + 0.09*ring(t-0.028, 1760, 25)),
      spring: new EffectVoice(ctx, this.mix, 0.24, t => 0.24*Math.exp(-17*t)*Math.sin(tau*(178*t+1.8*Math.sin(32*t)*Math.exp(-13*t)))
        + 0.17*ring(t, 1240, 51) + 0.15*ring(t-0.015, 330, 24)),
      boost: new EffectVoice(ctx, this.mix, 0.23, t => 0.18*ring(t, 784, 22) + 0.16*ring(t-0.022,1175,20)
        + 0.08*ring(t-0.034,1568,27)),
      portal: new EffectVoice(ctx, this.mix, 0.48, t => Math.sin(Math.PI*t/0.48)**2*Math.exp(-3*t)*
        (0.22*Math.sin(tau*(190*t+465*t*t)) + 0.14*Math.sin(tau*(285*t+697*t*t)) + 0.09*grain())),
      dead: new EffectVoice(ctx, this.mix, 0.40, t => {
        const crack = Math.exp(-62*t) + (t >= 0.034 ? 0.65*Math.exp(-73*(t-0.034)) : 0)
          + (t >= 0.095 ? 0.45*Math.exp(-59*(t-0.095)) : 0);
        return 0.32*crack*grain() + 0.19*ring(t, 71, 15) + 0.17*ring(t, 1730, 24)
          + 0.14*ring(t-0.034, 2240, 29) + 0.10*ring(t-0.095, 1170, 23);
      }),
      clear: new EffectVoice(ctx, this.mix, 0.61, t => 0.19*ring(t, 587, 9) + 0.17*ring(t-0.075, 740, 11)
        + 0.19*ring(t-0.15, 880, 9) + 0.13*ring(t-0.225, 1175, 12)),
    };
  }

  public start(when: number, offset: number, remaining = 0, period = 0.5): void {
    this.silence();
    for (let n = Math.floor(remaining); n >= 1; n--) {
      this.count.play(when - n * period, n === 1 ? 1.28 : 1);
    }
    if (remaining > 0) this.downbeat.play(when);
    offset -= this.bufferOrigin;
    if (offset >= this.song.duration) return;
    when += Math.max(0, -offset);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0, when);
    bus.gain.linearRampToValueAtTime(0.85, when + fadeSec);
    bus.connect(this.mix);
    const source = this.ctx.createBufferSource();
    source.buffer = this.song;
    source.connect(bus);
    source.onended = () => { source.disconnect(); bus.disconnect(); };
    source.start(when, Math.max(0, offset));
    this.source = source;
    this.bus = bus;
  }

  public play(cue: RunCue, combo = 0): void {
    const rate = cue === 'perfect' ? perfectRates[Math.max(0, combo - 1) % perfectRates.length] : 1;
    this.voices[cue].play(this.ctx.currentTime, rate);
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
    this.voices.spring.mute(now);
    this.voices.boost.mute(now);
    this.voices.crumble.mute(now);
    this.voices.portal.mute(now);
    this.voices.dead.mute(now);
    this.voices.clear.mute(now);
    this.count.mute(now);
    this.downbeat.mute(now);
  }

  public dispose(): void {
    this.silence();
    for (const voice of Object.values(this.voices)) voice.dispose();
    this.count.dispose();
    this.downbeat.dispose();
    this.mix.disconnect();
    this.limiter.disconnect();
  }
}

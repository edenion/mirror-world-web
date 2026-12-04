import type { Track } from '../chart/Track';
import type { AudioClock } from '../clock/AudioClock';
import { InputRing } from '../judge/InputRing';
import { evaluateTimingDelta, nearestChartBeat, type JudgeResult } from '../judge/JudgeSystem';
import { ReplayRecorder, startBeatOf, type ReplayPayload } from '../replay/ReplayRecorder';
import { Flight, type DeathReason } from '../physics/Flight';
import { TILE_SPACING } from '../physics/Kinematics';
import { spikeUp, surfaceY } from '../physics/Mechanisms';
import type { PlayMode } from '@schema/mode.schema';
import { GameState } from './GameState';

export type RunCue = 'jump' | 'land' | 'spring' | 'boost' | 'portal' | 'crumble' | 'perfect' | 'dead' | 'clear';
export type JudgmentListener = (beat: number, grade: JudgeResult, combo: number) => void;
type TimingSide = 'EARLY' | 'LATE' | null;
type Hit = Exclude<JudgeResult, 'MISS'>;

export interface RunSnapshot {
  mode: PlayMode;
  brokenTiles: ArrayLike<number>;
  state: GameState;
  beat: number;
  x: number;
  y: number;
  floorY: number;
  phase: number;
  combo: number;
  peakCombo: number;
  judgment: JudgeResult | null;
  timingSide: TimingSide;
  springBonus: boolean;
  portalBeat: number;
  innerWorld: boolean;
  takeoffBeat: number;
  landingBeat: number;
  feedbackUntil: number;
  death: DeathReason | null;
}

export class GameRun {
  private readonly frame: RunSnapshot;
  private readonly inputs = new InputRing();
  private readonly flight = new Flight();
  private readonly broken: Uint8Array;
  private buffered: Hit | null = null;
  private bufferedSide: TimingSide = null;
  private nextCrossing = 0;
  private playback?: ReplayPayload;
  private cursor = 0;
  private entryBeat = 0;
  private lastInput = -Infinity;
  private runSeed = 0;
  private initialOffset = 0;
  private scoredTakeoff = -1;
  readonly totals = { PERFECT: 0, GOOD: 0, MISS: 0 };

  constructor(
    public readonly track: Track,
    private readonly clock: AudioClock,
    private readonly cue?: (cue: RunCue) => void,
    private readonly onJudgment?: JudgmentListener,
    private readonly recorder = new ReplayRecorder()
  ) {
    this.broken = new Uint8Array(track.tiles.length);
    const y = surfaceY(track.tiles[0], 0);
    this.frame = { state: GameState.Menu, mode: 'standard', brokenTiles: this.broken, beat: 0, x: 0, y, floorY: y, phase: 0, combo: 0, peakCombo: 0,
      judgment: null, timingSide: null, springBonus: false, portalBeat: -1, innerWorld: false,
      takeoffBeat: 0, landingBeat: 0, feedbackUntil: 0, death: null };
  }

  public get view(): Readonly<RunSnapshot> { return this.frame; }
  public get replaying(): boolean { return !!this.playback; }

  public setMenuMode(mode: PlayMode): void {
    if (this.frame.state === GameState.Menu) this.frame.mode = mode;
  }

  public exportReplay(): ReplayPayload {
    return this.playback ?? this.recorder.snapshot(this.track.data.meta.id, this.runSeed, this.initialOffset, this.entryBeat, this.frame.mode);
  }

  public restart(startBeat = 0, seed = 0, mode: PlayMode = 'standard'): void { this.begin(startBeat, seed, mode); }

  public playReplay(replay: ReplayPayload): void {
    if (replay.chartId !== this.track.data.meta.id) throw new Error('录像与谱面不匹配。');
    this.clock.setUserOffsetMs(replay.offsetMs);
    this.begin(startBeatOf(replay), replay.seed, replay.mode, replay);
  }

  private begin(startBeat: number, seed: number, mode: PlayMode, replay?: ReplayPayload): void {
    const tile = this.track.tiles[startBeat];
    if (!tile) throw new RangeError('起始拍超出谱面。');
    this.entryBeat = startBeat;
    this.runSeed = seed;
    this.initialOffset = this.clock.userOffsetMs;
    this.playback = replay;
    this.cursor = replay?.inputs[0]?.action === 'START' ? 1 : 0;
    this.lastInput = -Infinity;
    this.scoredTakeoff = -1;
    this.recorder.reset();
    this.totals.PERFECT = this.totals.GOOD = this.totals.MISS = 0;
    const s = this.frame;
    s.mode = mode;
    this.broken.fill(0);
    this.inputs.clear();
    this.buffered = this.bufferedSide = null;
    this.nextCrossing = startBeat;
    s.portalBeat = -1;
    s.innerWorld = false;
    // A playtest/replay starting halfway through the song inherits the world at that beat.
    for (let i = 0; i < startBeat; i++) {
      if (this.track.tiles[i].type === 'portal') s.innerWorld = !s.innerWorld;
    }
    s.takeoffBeat = s.landingBeat = startBeat;
    s.timingSide = null;
    s.springBonus = false;
    s.state = GameState.Playing;
    s.beat = startBeat;
    s.x = startBeat * TILE_SPACING;
    s.phase = s.combo = s.peakCombo = s.feedbackUntil = 0;
    s.y = s.floorY = surfaceY(tile, startBeat);
    s.judgment = s.death = null;
    if (tile.type === 'gap') this.finish('gap');
    else if (spikeUp(tile, startBeat)) this.finish('spike');
    else if (this.track.lastBeat === startBeat) this.finish(null);
    else this.launch(startBeat, false);
  }

  public pause(): void {
    if (this.frame.state !== GameState.Playing) return;
    this.inputs.clear();
    this.frame.state = GameState.Paused;
  }

  public resume(): void {
    if (this.frame.state === GameState.Paused) this.frame.state = GameState.Playing;
  }

  public press(contextSec: number): void {
    if (this.frame.state !== GameState.Playing || this.playback) return;
    this.recorder.prepareBatch();
    this.inputs.push(this.clock.getCurrentBeat(contextSec));
  }

  public update(contextSec: number): void {
    if (this.frame.state !== GameState.Playing) return;
    const target = this.clock.getCurrentBeat(contextSec);
    if (this.playback) {
      const inputs = this.playback.inputs;
      while (this.cursor < inputs.length) {
        const input = inputs[this.cursor];
        const applied = input.appliedBeat ?? input.beatTime;
        if (applied > target) break;
        this.cursor++;
        if (!this.applyInput(input.beatTime, applied)) return;
      }
    } else {
      if (!this.consumeInputs(target)) return;
    }
    this.advance(target);
  }

  private consumeInputs(target: number): boolean {
    let input = this.inputs.peek();
    while (input !== undefined && input <= target) {
      this.inputs.shift();
      // Judge the device timestamp; an impulse joins the last presented pose or a later one.
      const beat = Math.max(input, this.lastInput);
      const applied = this.frame.beat > this.entryBeat ? Math.max(beat,this.frame.beat) : beat;
      if (!this.applyInput(beat, applied)) return false;
      this.lastInput = beat;
      this.recorder.record(beat, applied);
      input = this.inputs.peek();
    }
    return true;
  }

  private applyInput(inputBeat: number, applied: number): boolean {
    this.advance(applied);
    if (this.frame.state !== GameState.Playing) return false;
    const seconds = this.clock.beatToSeconds(inputBeat);
    const beat = nearestChartBeat(this.clock, inputBeat, seconds);
    const delta = Math.round((seconds - this.clock.beatToSeconds(beat)) / this.clock.rate * 1e9) / 1e6;
    const grade = evaluateTimingDelta(delta, this.frame.mode);
    const side = grade === 'PERFECT' ? null : delta < 0 ? 'EARLY' : 'LATE';
    if (grade === 'MISS') {
      this.frame.timingSide = side;
      this.frame.springBonus = false;
      this.frame.combo = 0;
      this.frame.judgment = grade;
      this.frame.feedbackUntil = inputBeat + 0.8;
      this.award(beat, grade);
    } else if (beat === this.flight.start && this.scoredTakeoff !== beat) {
      this.jump(beat, grade, side);
    } else if (beat === this.flight.end && delta <= 0 && this.buffered === null) {
      this.buffered = grade;
      this.bufferedSide = side;
    }
    return true;
  }

  private award(beat: number, grade: JudgeResult): void {
    this.totals[grade]++;
    this.onJudgment?.(beat, grade, this.frame.combo);
  }

  private launch(beat: number, manual: boolean): void {
    const s = this.frame;
    this.flight.launch(this.track, beat, manual, s.beat, s.y, s.beat > beat ? s.phase : 0, this.broken);
    s.takeoffBeat = beat;
    s.landingBeat = this.flight.end;
  }

  private jump(beat: number, grade: Hit, side: TimingSide): void {
    this.buffered = this.bufferedSide = null;
    this.launch(beat, true);
    this.scoredTakeoff = beat;
    this.frame.springBonus = this.flight.boostAt !== Infinity;
    this.frame.combo += this.frame.springBonus ? 2 : 1;
    this.frame.peakCombo = Math.max(this.frame.peakCombo, this.frame.combo);
    this.frame.timingSide = side;
    this.frame.judgment = grade;
    this.frame.feedbackUntil = beat + 0.8;
    this.award(beat, grade);
    this.cue?.('jump');
    if (grade === 'PERFECT') this.cue?.('perfect');
  }

  private advance(target: number): void {
    const f = this.flight;
    target = Math.max(this.frame.beat, target);
    if (target >= Math.min(f.end, f.impact) && !this.crossLandings(target)) return;
    this.sample(target);
  }

  /** Only landing/impact frames need to walk the intervening beat boundaries. */
  private crossLandings(target: number): boolean {
    const f = this.flight;
    while (target >= Math.min(f.end, f.impact)) {
      if (f.impact <= f.end) {
        this.sample(f.impact);
        this.finish(f.hazard);
        return false;
      }
      this.sample(f.end);
      if (f.end === this.track.lastBeat) {
        this.finish(null);
        return false;
      }
      this.cue?.(this.track.tiles[f.end].type === 'spring' ? 'spring' : 'land');
      if (this.buffered !== null) {
        this.jump(f.end, this.buffered, this.bufferedSide);
      } else {
        this.launch(f.end, false);
      }
    }
    return true;
  }

  private sample(beat: number): void {
    const start = this.flight.start;
    if (beat > start && !this.broken[start] && this.track.tiles[start].type === 'fragile') {
      this.broken[start] = 1;
      this.poseAt(start);
      this.cue?.('crumble');
    }
    const boost = this.flight.boostAt;
    if (this.frame.beat < boost && boost <= beat) {
      this.crossPortals(boost);
      this.poseAt(boost);
      this.cue?.('boost');
    }
    this.crossPortals(beat);
    this.poseAt(beat);
  }

  private crossPortals(through: number): void {
    const last = Math.min(through, this.track.tiles.length - 1);
    this.nextCrossing = Math.max(0, this.nextCrossing);
    while (this.nextCrossing <= last) {
      const center = this.nextCrossing++;
      if (this.track.tiles[center].type === 'portal') {
        this.poseAt(center);
        this.frame.portalBeat = center;
        this.frame.innerWorld = !this.frame.innerWorld;
        this.cue?.('portal');
      }
    }
  }

  private poseAt(beat: number): void {
    this.frame.beat = beat;
    this.flight.sample(beat, this.frame);
  }

  private finish(death: DeathReason | null): void {
    this.frame.death = death;
    this.frame.state = death ? GameState.Dead : GameState.Clear;
    if (death) {
      this.frame.combo = 0;
      this.frame.judgment = 'MISS';
      this.frame.timingSide = null;
      this.frame.springBonus = false;
      this.frame.feedbackUntil = this.frame.beat + 0.8;
      this.award(this.frame.beat, 'MISS');
    }
    this.cue?.(death ? 'dead' : 'clear');
  }
}

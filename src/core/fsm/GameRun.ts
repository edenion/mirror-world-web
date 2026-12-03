import type { Track } from '../chart/Track';
import type { AudioClock } from '../clock/AudioClock';
import { InputRing } from '../judge/InputRing';
import { evaluateTimingDelta, JUDGE_WINDOW_MS, nearestChartBeat, type JudgeResult } from '../judge/JudgeSystem';
import { ReplayRecorder, startBeatOf, type ReplayPayload } from '../replay/ReplayRecorder';
import { Flight, type DeathReason } from '../physics/Flight';
import { ELEVATION_STEP, TILE_SPACING } from '../physics/Kinematics';
import { GameState } from './GameState';

export type RunCue = 'jump' | 'land' | 'perfect' | 'dead' | 'clear';
export type JudgmentListener = (beat: number, grade: JudgeResult, combo: number) => void;
type Hit = Exclude<JudgeResult, 'MISS'>;

export interface RunSnapshot {
  state: GameState;
  beat: number;
  x: number;
  y: number;
  floorY: number;
  phase: number;
  combo: number;
  judgment: JudgeResult | null;
  feedbackUntil: number;
  death: DeathReason | null;
}

export class GameRun {
  private readonly frame: RunSnapshot;
  private readonly inputs = new InputRing();
  private readonly flight = new Flight();
  private buffered: Hit | null = null;
  private playback?: ReplayPayload;
  private cursor = 0;
  private entryBeat = 0;
  private lastInput = -Infinity;
  private runSeed = 0;
  private initialOffset = 0;
  readonly totals = { PERFECT: 0, GOOD: 0, MISS: 0 };

  constructor(
    public readonly track: Track,
    private readonly clock: AudioClock,
    private readonly cue?: (cue: RunCue) => void,
    private readonly onJudgment?: JudgmentListener,
    private readonly recorder = new ReplayRecorder()
  ) {
    const y = track.tiles[0].elevation * ELEVATION_STEP;
    this.frame = { state: GameState.Menu, beat: 0, x: 0, y, floorY: y, phase: 0, combo: 0,
      judgment: null, feedbackUntil: 0, death: null };
  }

  public get view(): Readonly<RunSnapshot> { return this.frame; }
  public get replaying(): boolean { return !!this.playback; }

  public exportReplay(): ReplayPayload {
    return this.playback ?? this.recorder.snapshot(this.track.data.meta.id, this.runSeed, this.initialOffset, this.entryBeat);
  }

  public restart(startBeat = 0, seed = 0): void { this.begin(startBeat, seed); }

  public playReplay(replay: ReplayPayload): void {
    if (replay.chartId !== this.track.data.meta.id) throw new Error('录像与谱面不匹配。');
    this.clock.setUserOffsetMs(replay.offsetMs);
    this.begin(startBeatOf(replay), replay.seed, replay);
  }

  private begin(startBeat: number, seed: number, replay?: ReplayPayload): void {
    const tile = this.track.tiles[startBeat];
    if (!tile) throw new RangeError('起始拍超出谱面。');
    this.entryBeat = startBeat;
    this.runSeed = seed;
    this.initialOffset = this.clock.userOffsetMs;
    this.playback = replay;
    this.cursor = replay?.inputs[0]?.action === 'START' ? 1 : 0;
    this.lastInput = -Infinity;
    this.recorder.reset();
    this.totals.PERFECT = this.totals.GOOD = this.totals.MISS = 0;
    const s = this.frame;
    this.inputs.clear();
    this.buffered = null;
    s.state = GameState.Playing;
    s.beat = startBeat;
    s.x = startBeat * TILE_SPACING;
    s.phase = s.combo = s.feedbackUntil = 0;
    s.y = s.floorY = tile.elevation * ELEVATION_STEP;
    s.judgment = s.death = null;
    if (tile.type === 'gap' || tile.type === 'spike') this.finish(tile.type);
    else if (this.track.lastBeat === startBeat) this.finish(null);
    else this.flight.launch(this.track, startBeat, false);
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
      while (this.cursor < inputs.length && inputs[this.cursor].beatTime <= target) {
        if (!this.applyInput(inputs[this.cursor++].beatTime)) return;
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
      // A delayed DOM event cannot undo an already committed landing. Inside a flight
      // retain the original sub-frame timestamp, even if a render frame has passed.
      let beat = Math.max(input, this.lastInput);
      if (this.flight.start !== this.entryBeat) beat = Math.max(beat, this.flight.start);
      if (!this.applyInput(beat)) return false;
      this.lastInput = beat;
      this.recorder.record(beat);
      input = this.inputs.peek();
    }
    return true;
  }

  private applyInput(inputBeat: number): boolean {
    this.advance(inputBeat);
    if (this.frame.state !== GameState.Playing) return false;
    const seconds = this.clock.beatToSeconds(inputBeat);
    const beat = nearestChartBeat(this.clock, inputBeat, seconds);
    const delta = Math.round((seconds - this.clock.beatToSeconds(beat)) / this.clock.rate * 1e9) / 1e6;
    const grade = evaluateTimingDelta(delta);
    if (grade === 'MISS' || delta < -JUDGE_WINDOW_MS.INPUT_BUFFER) {
      this.frame.combo = 0;
      // Accuracy and command buffering have different windows: an early GOOD
      // is still reported, but only the last 60 ms can arm the next takeoff.
      this.frame.judgment = grade;
      this.frame.feedbackUntil = inputBeat + 0.8;
      this.award(beat, grade);
    } else if (beat === this.flight.start && !this.flight.big) {
      this.jump(beat, grade);
    } else if (beat === this.flight.end && delta <= 0 && this.buffered === null) {
      this.buffered = grade;
    }
    return true;
  }

  private award(beat: number, grade: JudgeResult): void {
    this.totals[grade]++;
    this.onJudgment?.(beat, grade, this.frame.combo);
  }

  private jump(beat: number, grade: Hit): void {
    this.buffered = null;
    this.flight.launch(this.track, beat, true);
    this.frame.combo++;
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
      this.cue?.('land');
      if (this.buffered !== null) {
        this.jump(f.end, this.buffered);
      } else {
        f.launch(this.track, f.end, false);
      }
    }
    return true;
  }

  private sample(beat: number): void {
    this.frame.beat = beat;
    this.flight.sample(beat, this.frame);
  }

  private finish(death: DeathReason | null): void {
    this.frame.death = death;
    this.frame.state = death ? GameState.Dead : GameState.Clear;
    if (death) {
      this.frame.combo = 0;
      this.frame.judgment = 'MISS';
      this.award(this.frame.beat, 'MISS');
    }
    this.cue?.(death ? 'dead' : 'clear');
  }
}

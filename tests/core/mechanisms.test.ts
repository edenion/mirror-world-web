import { describe, expect, it } from 'vitest';
import { Track } from '@core/chart/Track';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { Flight } from '@core/physics/Flight';
import { ELEVATION_STEP } from '@core/physics/Kinematics';
import { cycleBeat, spikeUp, spikeWarning, surfaceY } from '@core/physics/Mechanisms';
import { evaluateTimingDelta } from '@core/judge/JudgeSystem';
import { parseReplay } from '@core/replay/ReplayRecorder';
import type { PlayMode } from '@schema/mode.schema';
import spiral from '../../public/charts/demo-03.json';
import { spiralTaps } from '../fixtures/demoRoute';

const chart = (tiles: object[]) => Track.parse({...spiral, timingPoints:[], tiles:tiles.map((t,beat)=>({beat,...t}))});
function session(track: Track, mode: PlayMode = 'standard') {
  const clock = new AudioClock({getCurrentTimeSec:()=>0});
  clock.configure(track.data.meta.bpm,0,19,track.data.timingPoints);
  clock.start();
  const trace: unknown[][] = [], cues: string[] = [];
  const run = new GameRun(track,clock,c=>cues.push(c),(b,g,n)=>trace.push([b,g,n]));
  run.setMenuMode(mode);
  run.restart(0,717,mode);
  return { run, clock, trace, cues, step: (b: number)=>run.update(clock.getContextTimeAtBeat(b)) };
}

describe('beat-driven mechanisms', () => {
  it('has a half-beat warning and a half-open lethal interval, including negative phase and seek', () => {
    const t = {beat:1,type:'pulse_spike',elevation:0,periodBeats:3,phaseBeats:-1} as const;
    expect(cycleBeat(t,-1.25)).toBe(2.75);
    expect(spikeWarning(t,1.5)).toBe(0);
    expect(spikeWarning(t,1.75)).toBe(0.5);
    expect(spikeUp(t,1.999)).toBe(false);
    expect(spikeUp(t,2)).toBe(true);
    expect(spikeUp(t,3.5)).toBe(false);
    expect(()=>chart([{type:'pulse_spike'}])).toThrow();
    expect(()=>chart([{type:'pulse_spike',phaseBeats:0.5}])).not.toThrow();
  });

  it('uses the actual contact instant on approach and departure, even across a skipped frame', () => {
    const lane = (phaseBeats: number) => chart([{}, {type:'pulse_spike',phaseBeats}, {}]);
    for (const phase of [0.89, 1, 1.05]) {
      const s = session(lane(phase)); s.step(10);
      expect(s.run.view.death).toBe('spike');
      expect(s.run.view.beat).toBeCloseTo(phase,8);
    }
    const safe = session(lane(1.5)); safe.step(4);
    expect(safe.run.view.state).toBe(GameState.Clear);
    const vault = session(lane(1)); vault.run.press(vault.clock.getContextTimeAtBeat(0)); vault.step(4);
    expect(vault.run.view.state).toBe(GameState.Clear);
    vault.run.restart(1); expect(vault.run.view.death).toBe('spike');
  });

  it('lands and leaves at the exact height of the moving deck and joins late input continuously', () => {
    const track = chart([{}, {type:'elevator',periodBeats:4,phaseBeats:0}, {}, {}]);
    const lift = track.tiles[1], s = session(track);
    expect(surfaceY(lift,0)).toBe(0);
    expect(surfaceY(lift,2)).toBe(ELEVATION_STEP);
    expect(surfaceY(lift,3)).toBe(surfaceY(lift,1));
    s.step(1);
    expect(s.run.view.y).toBeCloseTo(surfaceY(lift,1),9);
    s.step(1.1); const {y,phase} = s.run.view;
    s.run.press(s.clock.getContextTimeAtBeat(1.1)); s.step(1.1);
    expect(s.run.view.y).toBeCloseTo(y,9); expect(s.run.view.phase).toBeCloseTo(phase);
    s.step(4); expect(s.run.view.state).toBe(GameState.Clear);
    s.run.restart(1); expect(s.run.view.floorY).toBe(surfaceY(lift,1));
  });

  it('detects a lift rising into the flight between the lip and the landing', () => {
    const track = chart([{}, {type:'elevator',periodBeats:1,phaseBeats:0.25}, {}]);
    const f = new Flight();
    f.launch(track,0,false);
    expect(f.hazard).toBe('wall');
    expect(f.impact).toBeGreaterThan(0.42);
    expect(f.impact).toBeLessThan(0.75);
    const pose = {x:0,y:0,phase:0,floorY:0};
    f.sample(f.impact,pose);
    expect(pose.y).toBeCloseTo(surfaceY(track.tiles[1],f.impact),8);
    // A late replan that starts inside the moving lip collides immediately.
    f.launch(track,0,false,0.7,0.5,0.7);
    expect(f.hazard).toBe('wall');
    expect(f.impact).toBeCloseTo(0.7);
    const tooHigh = session(chart([{}, {type:'elevator',elevation:2}]));
    tooHigh.step(2); expect(tooHigh.run.view.death).toBe('wall');
  });

  it('breaks only a departed fragile deck, retains holes across pause, treats a return as a gap, and resets in place', () => {
    const track = chart([{}, {type:'fragile'}, {type:'fragile'}, {}, {type:'fragile'}]);
    const s = session(track), broken = s.run.view.brokenTiles;
    s.run.press(s.clock.getContextTimeAtBeat(0)); s.step(2);
    expect(broken[1]).toBe(0); expect(broken[2]).toBe(0);
    s.step(2.1); s.run.pause(); s.run.setMenuMode('hardcore'); s.run.resume(); s.step(5);
    expect(s.run.view.mode).toBe('standard');
    expect(broken[2]).toBe(1); expect(broken[4]).toBe(0);
    expect(s.cues.filter(c=>c==='crumble')).toHaveLength(1);
    const revisit = new Flight();
    revisit.launch(track,1,false,1,0,0,broken);
    expect(revisit.hazard).toBe('gap'); expect(revisit.impact).toBe(2);
    revisit.launch(track,1,true,1,0,0,broken); expect(revisit.hazard).toBeNull();
    const missingStair = chart([{}, {type:'fragile',elevation:2}, {}]);
    revisit.launch(missingStair,0,true,0,0,0,new Uint8Array([0,1,0]));
    expect(revisit.end).toBe(2); expect(revisit.hazard).toBeNull();
    s.run.restart(); expect(s.run.view.brokenTiles).toBe(broken); expect(broken[2]).toBe(0);
  });
});

describe('mode and replay', () => {
  it.each([-1,1])('includes both signed window boundaries and buffers the entire hardcore GOOD window (%i)', sign => {
    for (const [ms,grade] of [[35,'PERFECT'],[35.001,'GOOD'],[70,'GOOD'],[70.001,'MISS']] as const) {
      expect(evaluateTimingDelta(ms*sign,'hardcore')).toBe(grade);
      const s = session(chart([{}, {}, {type:'gap'}, {}]),'hardcore');
      s.run.press(s.clock.getContextTimeAtBeat(1)+ms*sign/1000); s.step(4);
      expect(s.trace[0][1]).toBe(grade);
      expect(s.run.view.state).toBe(grade === 'MISS' ? GameState.Dead : GameState.Clear);
    }
  });

  it.each(['standard','hardcore'] as const)('replays the entire Spiral route including every break, grade and boost (%s)', mode => {
    const track = Track.parse(spiral), live = session(track,mode);
    live.run.press(live.clock.getContextTimeAtBeat(2)-0.12);
    for (const beat of spiralTaps) {
      const time = live.clock.getContextTimeAtBeat(beat) + (beat % 2 ? 0.040 : -0.060);
      live.run.press(time); live.run.update(time+0.001);
    }
    live.step(99);
    expect(live.run.view).toMatchObject({state:GameState.Clear,beat:96,mode});
    expect(live.cues).toContain('crumble'); expect(live.cues).toContain('boost');
    expect(live.trace.find(e=>e[0]===9)?.[1]).toBe(mode==='standard'?'PERFECT':'GOOD');
    const tape = live.run.exportReplay(); expect(tape.mode).toBe(mode);
    for (const stride of [1/144,0.87,200]) {
      const copy = session(track,mode === 'hardcore' ? 'standard' : 'hardcore');
      copy.run.playReplay(parseReplay(JSON.stringify(tape),track));
      for (let b=0;b<97;b+=stride) copy.step(b);
      copy.step(100);
      expect(copy.run.view).toEqual(live.run.view);
      expect(copy.trace).toEqual(live.trace); expect(copy.cues).toEqual(live.cues);
    }
    const legacy = parseReplay(JSON.stringify({...tape,mode:undefined}),track);
    expect(legacy.mode).toBe('standard');
  });
});

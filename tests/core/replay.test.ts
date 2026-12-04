import { describe, expect, it } from 'vitest';
import demo from '../../public/charts/demo-01.json';
import { Track } from '@core/chart/Track';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { parseReplay, ReplayRecorder, type ReplayPayload } from '@core/replay/ReplayRecorder';

const track = Track.parse({ ...demo, meta:{...demo.meta,offsetMs:130}, timingPoints:[{beat:2.5,bpm:150}],
  tiles:['normal','normal','spike','normal','normal','normal','normal','normal','gap','normal'].map((type,beat)=>({type,beat})) });

function setup(epoch: number, offset: number, chart = track) {
  const clock = new AudioClock({getCurrentTimeSec:()=>epoch});
  clock.configure(chart.data.meta.bpm,chart.data.meta.offsetMs,offset,chart.data.timingPoints);
  const trace: unknown[][] = [];
  const run = new GameRun(chart,clock,undefined,(beat,grade,combo)=>trace.push([beat,grade,combo]));
  clock.start(epoch);
  return {run,clock,trace,step:(b: number)=>run.update(clock.getContextTimeAtBeat(b))};
}

function play(data: ReplayPayload, stepSize: number, epoch: number, chart = track) {
  const s = setup(epoch,-189,chart);
  s.run.playReplay(parseReplay(JSON.stringify(data),chart));
  expect(s.clock.userOffsetMs).toBeCloseTo(data.offsetMs);
  for (let beat = -0.4; beat <= chart.lastBeat + 2; beat+=stepSize) {
    s.run.press(s.clock.getContextTimeAtBeat(beat)); // Human input cannot affect playback.
    s.step(beat);
  }
  s.step(chart.lastBeat+1);
  return {trace:s.trace,view:s.run.view,totals:s.run.totals};
}

describe('canonical fractional-beat replay', () => {
  it.each([true,false])('reproduces every grade, combo and terminal pose across stalls and epochs, clear=%s', clear => {
    const live = setup(200,54); live.run.restart(0,4294967295);
    const press = (beat: number,ms: number) => {
      const t=live.clock.getContextTimeAtBeat(beat)+ms/1000;
      live.run.press(t); live.run.update(t+0.00001);
    };
    press(0,-130); press(1,-35); press(4,110); press(5,76);
    live.run.pause(); live.clock.stop(); live.clock.start(517); live.run.resume();
    if(clear) press(7,-40);
    live.step(12);
    expect(live.run.view.state).toBe(clear ? GameState.Clear : GameState.Dead);
    expect(Object.values(live.run.totals).every(n=>n>0)).toBe(true);
    const data = live.run.exportReplay();
    expect(data).toMatchObject({chartId:track.data.meta.id,seed:4294967295,offsetMs:54});
    expect(data.inputs[0].beatTime).toBeLessThan(0);
    const expected={trace:live.trace,view:live.run.view,totals:live.run.totals};
    expect(play(data,1/144,28)).toEqual(expected);
    expect(play(data,80,12345)).toEqual(expected);
    live.run.restart(); expect(live.run.exportReplay().inputs).toEqual([]);
  });
  it('preserves a selected editor start and an input delivered after the landing was committed', () => {
    const s=setup(40,20); s.run.restart(3,78); s.step(4.12);
    s.run.press(s.clock.getContextTimeAtBeat(3.99)); s.step(4.15);
    s.step(12);
    const data=s.run.exportReplay();
    expect(data.inputs[0]).toEqual({action:'START',beatTime:3});
    expect(data.inputs[1].beatTime).toBeCloseTo(3.99);
    expect(data.inputs[1].appliedBeat).toBeCloseTo(4.12);
    expect(play(data,8,300)).toEqual({trace:s.trace,view:s.run.view,totals:s.run.totals});
    s.run.playReplay(data); expect(s.run.replaying).toBe(true); expect(s.run.exportReplay()).toEqual(data);
  });
  it('retains the rendered pose when a late packet is graded by its earlier device timestamp', () => {
    const live = setup(0,0);
    live.run.restart();
    live.step(1.17);
    const {x,y,phase} = live.run.view;
    live.run.press(live.clock.getContextTimeAtBeat(1.06));
    live.step(1.17);
    expect(live.run.view).toMatchObject({x,y,phase,combo:1,judgment:'PERFECT'});
    const tape = live.run.exportReplay();
    expect(tape.inputs[0].appliedBeat).toBeCloseTo(1.17);
    const watch = setup(30,0);
    watch.run.playReplay(tape);
    for (const beat of [1.18,1.7,2,2.5,3]) {
      live.step(beat); watch.step(beat);
      expect(watch.run.view.y).toBeCloseTo(live.run.view.y,10);
      expect(watch.run.view.phase).toBeCloseTo(live.run.view.phase,10);
    }
    expect(watch.trace).toEqual(live.trace);
  });

  it('records only drained inputs on queue overflow or pause and feeds dense recordings without the live ring', () => {
    const s=setup(0,0); s.run.restart();
    for(let k=0;k<100;k++) s.run.press(s.clock.getContextTimeAtBeat(0.25+k/2000));
    s.step(0.4); s.run.press(s.clock.getContextTimeAtBeat(1)); s.run.pause(); s.run.resume();
    for(let k=0;k<35;k++) s.run.press(s.clock.getContextTimeAtBeat(0.49+k/2000));
    s.step(12);
    const data=s.run.exportReplay();
    expect(data.inputs).toHaveLength(99);
    expect(play(data,50,2).trace).toEqual(s.trace);
  });
  it('extends typed pages off the recording path and reuses them on restart', () => {
    const jobs: (()=>void)[]=[];
    const recorder=new ReplayRecorder(cb=>jobs.push(cb));
    for(let i=0;i<6500;i++){
      recorder.prepareBatch(); recorder.record(i/100);
      if(i%64===63) jobs.shift()?.();
    }
    expect(recorder.snapshot('x',1,0,0).inputs.at(-1)).toEqual({action:'JUMP',beatTime:64.99});
    recorder.reset(); expect(recorder.snapshot('x',2,0,1).inputs).toEqual([{action:'START',beatTime:1}]);
  });
  it('rejects malformed JSON, unknown actions, mismatched charts, unordered or out-of-bounds inputs', () => {
    const s=setup(1,0); s.run.restart();const data=s.run.exportReplay();
    const parse=(patch: object)=>parseReplay(JSON.stringify({...data,...patch}),track);
    expect(()=>parseReplay(']',track)).toThrow(/JSON/);
    for(const patch of [{offsetMs:201},{seed:-1},{chartId:'wrong'},{inputs:[{action:'FLY',beatTime:0}]},
      {inputs:[{action:'JUMP',beatTime:2},{action:'JUMP',beatTime:1}]},
      {inputs:[{action:'START',beatTime:0.5}]},{inputs:[{action:'JUMP',beatTime:11}]}]) expect(()=>parse(patch)).toThrow();
    expect(()=>s.run.playReplay({...data,chartId:'wrong'})).toThrow();
    s.run.restart(9,7); expect(play(s.run.exportReplay(),10,3).view.state).toBe(GameState.Clear);
  });
});

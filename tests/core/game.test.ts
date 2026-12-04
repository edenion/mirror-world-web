import { describe, expect, it } from 'vitest';
import demo from '../../public/charts/demo-01.json';
import drive from '../../public/charts/demo-02.json';
import { demoTaps, driveTaps } from '../fixtures/demoRoute';
import { Track } from '@core/chart/Track';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun, type RunCue } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import { Flight, PLAYER_SIZE, TILE_WIDTH } from '@core/physics/Flight';

function trackOf(...terrain: (string | number)[]): Track {
  return Track.parse({ ...demo, timingPoints: [], tiles: terrain.map((value, beat) =>
    typeof value === 'number' ? { beat, elevation: value } : { beat, type: value }) });
}

function setup(track: Track) {
  const clock = new AudioClock({ getCurrentTimeSec: () => 10 });
  clock.configure(track.data.meta.bpm, track.data.meta.offsetMs, 0, track.data.timingPoints);
  clock.start();
  const cues: RunCue[] = [];
  const game = new GameRun(track, clock, cue => cues.push(cue));
  expect(game.view.state).toBe(GameState.Menu);
  game.restart();
  const step = (beat: number) => game.update(clock.getContextTimeAtBeat(beat));
  const press = (beat: number, ms = 0) => game.press(clock.getContextTimeAtBeat(beat) + ms / 1000);
  return { game, clock, step, press, cues };
}

describe('chart index', () => {
  it('indexes unordered explicit tiles and preserves the chart defaults', () => {
    const track = Track.parse({ ...demo, tiles: [{ beat: 1, type: 'gap' }, { beat: 0 }] });
    expect(track.tileAt(0.95)).toEqual({ beat: 0, elevation: 0, type: 'normal' });
    expect(track.tileAt(1)?.type).toBe('gap');
    expect(track.tileAt(2)).toBeUndefined();
    expect(track.tileAt(-0.01)).toBeUndefined();
    expect(track.lastBeat).toBe(1);
    expect(() => Track.parse({ ...demo, meta: { ...demo.meta, bpm: Infinity } })).toThrow();
  });

  it.each([[], [{ beat: 0 }, { beat: 0 }], [{ beat: 50000000 }], [{ beat: 0, type: 'spike' }],
    [{ beat: 0, type: 'gap' }], [{ beat: 0, type: 'unknown' }], [{ beat: 0, elevation: -1 }]])(
    'rejects invalid tiles %j', (...tiles) => {
      expect(() => Track.parse({ ...demo, tiles })).toThrow();
    }
  );
});

describe('beat-driven run', () => {
  it.each([0, 0.16, 1.65])('joins both spring arcs on a descent with takeoff at %s', takeoff => {
    const track = Track.parse({...demo, tiles: [
      {beat:0,type:'spring',elevation:3}, {beat:1,type:'gap'}, {beat:2,elevation:1},
    ]});
    const flight = new Flight();
    const pose = {x:0,y:0,phase:0,floorY:0};
    flight.launch(track,0,true,takeoff,3*ELEVATION_STEP);
    const height = (beat: number) => { flight.sample(beat,pose); return pose.y; };
    expect(height(flight.boostAt - 1e-9)).toBeCloseTo(height(flight.boostAt),6);
    expect(height(flight.boostAt + 1e-9)).toBeCloseTo(height(flight.boostAt),6);
    expect(height(2)).toBeCloseTo(ELEVATION_STEP,9);
    expect(flight.hazard).toBeNull();
  });

  it('bounds the portal scan at both ends, including an oversized catch-up interval', () => {
    const {game,cues} = setup(trackOf(0,'portal',0));
    game['nextCrossing'] = -1;
    game['crossPortals'](Number.MAX_SAFE_INTEGER);
    game['crossPortals'](Infinity);
    expect(cues).toEqual(['portal']);
    expect(game.view.portalBeat).toBe(1);
  });

  it.each(['spike', 'gap', 'wall'] as const)('stops exactly at %s even when a frame skips the finish', hazard => {
    const { game, step, cues } = setup(trackOf(0, hazard === 'wall' ? 1 : hazard, 0));
    step(8);
    expect(game.view.state).toBe(GameState.Dead);
    expect(game.view.death).toBe(hazard);
    if (hazard === 'gap') expect(game.view.beat).toBe(1);
    if (hazard === 'wall') expect(game.view.beat).toBe(1 - (TILE_WIDTH + PLAYER_SIZE) / (2 * TILE_SPACING));
    if (hazard === 'spike') expect(game.view.beat).toBeGreaterThan(0.5);
    expect(game.view.beat).toBeLessThanOrEqual(1);
    expect(cues).toEqual(['dead']);
  });

  it.each(['normal', 'spike', 'gap'])('vaults %s over two beats with continuous motion', hazard => {
    const { game, step, press, cues } = setup(trackOf(0, hazard, 0));
    press(0);
    step(1);
    expect(game.view).toMatchObject({ state: GameState.Playing, x: TILE_SPACING, y: 2.3, combo: 1 });
    press(1); // No second launch at the apex.
    step(2);
    expect(game.view).toMatchObject({ state: GameState.Clear, x: TILE_SPACING * 2, y: 0, combo: 1 });
    expect(cues).toEqual(['jump', 'perfect', 'clear']);
  });

  it('only climbs one tier per deliberate jump; descends automatically', () => {
    const { game, step, press } = setup(trackOf(0, 1, 0));
    press(0, 90);
    step(1);
    expect(game.view).toMatchObject({ y: ELEVATION_STEP, judgment: 'GOOD', combo: 1 });
    step(2);
    expect(game.view).toMatchObject({ state: GameState.Clear, y: 0 });
    const wall = setup(trackOf(0, 2));
    wall.press(0);
    wall.step(1);
    expect(wall.game.view.death).toBe('wall');
  });

  it('carries the inner world through rest, pause and a selected start, then exits on the next crossing', () => {
    const {game,step} = setup(trackOf(0,'portal',0,0,'portal',0));
    step(1.7); expect(game.view.innerWorld).toBe(true);
    game.pause(); step(10); game.resume();
    step(3.8); expect(game.view.innerWorld).toBe(true);
    step(4); expect(game.view.innerWorld).toBe(false);
    game.restart(3); expect(game.view.innerWorld).toBe(true);
    step(7); expect(game.view).toMatchObject({state:GameState.Clear, portalBeat:4, innerWorld:false});
    game.restart(); expect(game.view).toMatchObject({innerWorld:false, portalBeat:-1});
  });

  it('retains the highest combo after a terminal collision and clears it on restart', () => {
    const {game,press,step} = setup(trackOf(0,0,0,0,'gap',0));
    press(0); step(4);
    expect(game.view).toMatchObject({state:GameState.Dead,combo:0,peakCombo:1});
    game.restart(); expect(game.view.peakCombo).toBe(0);
  });

  it('stays above an elevated spike until the cube clears it on a downhill vault', () => {
    const track = Track.parse({ ...demo, tiles: [
      { beat: 0, elevation: 4 }, { beat: 1, type: 'spike', elevation: 4 }, { beat: 2, elevation: 0 },
    ] });
    const { game, step, press } = setup(track);
    press(0);
    for (let frame = 60; frame <= 140; frame++) {
      step(frame / 100);
      expect(game.view.y).toBeGreaterThan(4 * ELEVATION_STEP + 1.05);
    }
    step(2);
    expect(game.view).toMatchObject({ y: 0, state: GameState.Clear });
  });

  it.each([[-90.001, false], [-90, true], [-75, true], [-61, true], [-60, true], [-45, true], [90, true], [90.001, false]] as const)(
    'resolves an input at %+d ms even when processed after landing', (ms, clears) => {
      const { game, step, press } = setup(trackOf(0, 0, 'gap', 0));
      press(1, ms);
      if (ms < 0) {
        step(0.99);
        expect(game.view.combo).toBe(0);
      }
      step(4);
      expect(game.view.state).toBe(clears ? GameState.Clear : GameState.Dead);
    }
  );

  it('freezes a paused pose, retains a valid buffer, and clears queued inputs on restart', () => {
    const { game, step, press, cues } = setup(trackOf(0, 0, 'spike', 0));
    press(1, -50);
    press(1, -49); // Only one launch for the landing.
    step(0.99);
    game.pause();
    const paused = { ...game.view };
    press(2);
    step(50);
    expect(game.view).toEqual(paused);
    game.resume();
    step(1.2);
    expect(game.view.combo).toBe(1);
    step(3);
    expect(cues).toEqual(['land', 'jump', 'clear']);
    const reused = game.view;
    game.restart();
    expect(game.view).toBe(reused);
    expect(game.view).toMatchObject({ beat: 0, x: 0, combo: 0, judgment: null, death: null, state: GameState.Playing });
    press(1);
    game.restart();
    step(4);
    expect(game.view.death).toBe('spike');
    game.restart();
    expect(game.view.death).toBeNull();
  });

  it('checks unsafe final tiles before clear and handles a single safe tile', () => {
    expect(setup(trackOf(0)).game.view.state).toBe(GameState.Clear);
    const run = setup(trackOf(0, 'gap'));
    run.press(0);
    run.step(1);
    expect(run.game.view.state).toBe(GameState.Dead);
  });

  it.each([-90,-75,-61])('preserves an existing combo when armed %i ms before landing', ms => {
    const { game, step, press } = setup(trackOf(0, 1, 'gap', 0));
    press(0); press(1, ms); step(0.999);
    expect(game.view.combo).toBe(1);
    step(3);
    expect(game.view).toMatchObject({ state:GameState.Clear, judgment:'GOOD', combo:2 });
  });

  it.each([20,45,75,90])('joins the displayed bounce continuously at +%i ms and lands on beat', ms => {
    const { game, step, press } = setup(trackOf(0, 'spike', 0));
    const beat = ms/500;
    step(beat);
    const {x,y,phase} = game.view;
    press(0, ms); step(beat);
    expect(game.view).toMatchObject({x,y,phase,combo:1});
    step(beat + 0.001);
    expect(game.view.y).toBeGreaterThan(y);
    expect(game.view.y-y).toBeLessThan(0.012);
    step(2); expect(game.view).toMatchObject({state:GameState.Clear,beat:2,y:0});
  });

  it('checks the middle cone during a vault, even when the landing is clear', () => {
    const track = Track.parse({ ...demo, tiles: [
      {beat:0}, {beat:1,type:'spike'}, {beat:2},
    ]});
    const flight = new Flight();
    // Join mid-flight with the player's leading edge already touching the cone.
    flight.launch(track, 0, true, 0.8, 0.5, 0.8);
    expect(flight.end).toBe(2);
    expect(flight.hazard).toBe('spike');
    expect(flight.impact).toBeCloseTo(0.8);
    flight.launch(track, 0, true);
    expect(flight.impact).toBe(Infinity);
  });

  it('samples a stationary pose when launched on the last tile', () => {
    const t=trackOf(2), f=new Flight();
    f.launch(t,0,true);
    const s={x:0,y:0,floorY:0,phase:0};
    f.sample(0,s);
    expect(s).toMatchObject({x:0,y:2*ELEVATION_STEP,floorY:2*ELEVATION_STEP});
    expect(Number.isFinite(s.phase)).toBe(true);
  });

  it('requires separate taps for two adjacent stairs and keeps the one-beat apex at 1.70', () => {
    const run = setup(trackOf(0,1,2,2));
    run.press(0);
    let peak = 0;
    for (let i=0; i<=100; i++) {
      run.step(i/100);
      peak = Math.max(peak,run.game.view.y);
    }
    expect(peak).toBeCloseTo(1.7,3);
    expect(run.game.view).toMatchObject({beat:1,y:1.2,combo:1});
    run.press(1);
    run.step(2);
    expect(run.game.view).toMatchObject({beat:2,y:2.4,combo:2});
    run.step(3);
    expect(run.game.view.state).toBe(GameState.Clear);
  });

  it('takes the adjacent higher tile first, even if its top has a spike', () => {
    const track = Track.parse({...demo,tiles:[{beat:0},{beat:1,type:'spike',elevation:1},{beat:2}]});
    const flight = new Flight();
    flight.launch(track,0,true);
    expect(flight.end).toBe(1);
    expect(flight.hazard).toBe('spike');
  });

  it('makes tapping and resting on flat ground lead to different landing hazards', () => {
    const track = trackOf(0,0,'gap',0);
    const early = setup(track);
    early.press(0); early.press(1); early.step(3);
    expect(early.game.view).toMatchObject({state:GameState.Dead,death:'gap',beat:2});
    const safe = setup(track);
    safe.step(0.5); expect(safe.game.view.y).toBeCloseTo(1.05);
    safe.press(1); safe.step(3);
    expect(safe.game.view).toMatchObject({state:GameState.Clear,combo:1});
  });

  it('only a tapped spring can vault across the trench to a two-tier landing', () => {
    const track = trackOf(0,'spring','gap',2);
    const idle = setup(track);
    idle.step(1.5); expect(idle.game.view.y).toBeCloseTo(1.22);
    idle.step(3);
    expect(idle.game.view).toMatchObject({state:GameState.Dead,death:'gap',combo:0});
    expect(idle.cues).toEqual(['spring','dead']);
    const tap = setup(track);
    tap.press(1,-75); tap.step(3);
    expect(tap.game.view).toMatchObject({state:GameState.Clear,y:2.4,combo:2,judgment:'GOOD',timingSide:'EARLY'});
    const plain = setup(trackOf(0,0,'gap',2));
    plain.press(1); plain.step(3); expect(plain.game.view.death).toBe('wall');
    const stair = setup(trackOf('spring',1,'gap'));
    stair.press(0); stair.step(1);
    expect(stair.game.view).toMatchObject({beat:1,y:1.2,phase:0});
  });

  it('never advances to an input ahead of the sampled clock or revives a terminal run', () => {
    const { game, step, press } = setup(trackOf(0, 'spike', 0));
    press(1.5);
    step(0.25);
    expect(game.view.beat).toBe(0.25);
    step(2);
    expect(game.view.death).toBe('spike');
    game.pause();
    game.resume();
    expect(game.view.state).toBe(GameState.Dead);
  });

  it('opens with four complete, safe automatic landings before asking for beat four', () => {
    const track = Track.parse(demo);
    expect(track.tiles.slice(0,5).every(t => t.type === 'normal' && t.elevation === 0)).toBe(true);
    const run = setup(track);
    run.step(4);
    expect(run.game.view).toMatchObject({beat:4,y:0,state:GameState.Playing,combo:0});
    expect(run.cues).toEqual(['land','land','land','land']);
    run.press(4,68); run.step(6);
    expect(run.game.view).toMatchObject({beat:6,y:0,combo:1,judgment:'GOOD',timingSide:'LATE'});
    run.game.restart(); run.step(6);
    expect(run.game.view.death).toBe('spike');
    expect(run.game.view.beat).toBeGreaterThan(4);
  });

  it.each([[-115,'MISS','EARLY'],[-70,'GOOD','EARLY'],[0,'PERFECT',null],[70,'GOOD','LATE'],[115,'MISS','LATE']] as const)(
    'retains the signed feedback for a %+i ms tap across buffering and replay', (ms,grade,side) => {
      const run = setup(trackOf(0,0,0,0,0));
      run.press(1,ms); run.step(1.4);
      expect(run.game.view).toMatchObject({judgment:grade,timingSide:side});
      const state = { ...run.game.view };
      run.game.playReplay(run.game.exportReplay()); run.step(1.4);
      expect(run.game.view).toEqual(state);
  });

  it('passes portal planes in flight and on landing exactly once, even when a frame crosses both', () => {
    const track = trackOf(0,'portal','portal',0);
    const clock = new AudioClock({getCurrentTimeSec:()=>0});
    clock.configure(120,0,0,[]); clock.start();
    const log: number[][] = [];
    const game = new GameRun(track,clock, cue => {
      if (cue === 'portal') log.push([game.view.portalBeat,game.view.beat,game.view.y]);
    });
    game.restart(); game.press(0); game.update(clock.getContextTimeAtBeat(3));
    expect(log).toEqual([[1,1,2.3],[2,2,0]]);
    const tape = game.exportReplay();
    log.length=0; game.playReplay(tape);
    for (let i=0; i<=96; i++) game.update(clock.getContextTimeAtBeat(i/32));
    expect(log).toEqual([[1,1,2.3],[2,2,0]]);
    log.length=0; game.restart(1);
    expect(game.view.portalBeat).toBe(-1);
    game.update(clock.getContextTimeAtBeat(1)); game.pause(); game.resume(); game.update(clock.getContextTimeAtBeat(1));
    expect(log).toEqual([[1,1,0]]);
    const blocked = setup(trackOf(0,1,'portal',0)); blocked.step(3);
    expect(blocked.cues).toEqual(['dead']); expect(blocked.game.view.portalBeat).toBe(-1);
  });

  it('joins the two spring arcs continuously and awards the bonus only once', () => {
    const run = setup(trackOf(0,'spring','portal',2,2));
    run.step(1); run.press(1,65);
    const release = 1.13 + (3-1.13)*0.44;
    run.step(release-0.001); const before = run.game.view.y;
    run.step(release); const at = run.game.view.y;
    run.step(release+0.001); const after = run.game.view.y;
    expect(at).toBeCloseTo(1.48,5);
    expect(before-at).toBeGreaterThan(0); expect(before-at).toBeLessThan(0.006);
    expect(after-at).toBeGreaterThan(0); expect(after-at).toBeLessThan(0.006);
    run.step(4);
    expect(run.game.view).toMatchObject({state:GameState.Clear,combo:2,portalBeat:2});
    expect(run.game.totals).toEqual({PERFECT:0,GOOD:1,MISS:0});
    expect(run.cues).toEqual(['spring','jump','boost','portal','land','clear']);
  });

  it('punishes a second flat vault at beat 6 and an idle spring at beat 16 in the published demo', () => {
    const track = Track.parse(demo);
    const impatient = setup(track);
    for (const beat of [4,6]) impatient.press(beat);
    impatient.step(10);
    expect(impatient.game.view).toMatchObject({state:GameState.Dead,death:'gap',beat:8});
    const idleSpring = setup(track);
    for (const beat of demoTaps) if (beat < 16) idleSpring.press(beat);
    idleSpring.step(20);
    expect(idleSpring.game.view).toMatchObject({state:GameState.Dead,death:'gap',beat:17});
  });

  it('plays the entire published demo identically with smooth and stalled rendering', () => {
    const track = Track.parse(demo);
    expect(track.lastBeat).toBeGreaterThanOrEqual(64);
    function play(framesPerBeat: number) {
      const { game, press, step } = setup(track);
      for (const beat of demoTaps) press(beat,-35);
      for (let frame = 0; frame < track.lastBeat*framesPerBeat; frame++) step(frame/framesPerBeat);
      step(track.lastBeat + 1);
      return game.view;
    }
    const result = play(64);
    expect(result.state).toBe(GameState.Clear);
    expect(result.beat).toBe(track.lastBeat);
    expect(result.combo).toBe(demoTaps.length + 3);
    expect(play(0)).toEqual(result);
  });

  it('clears the faster course and reproduces all four realm transitions from its recording', () => {
    const track = Track.parse(drive);
    const {game,press,step} = setup(track);
    for (const beat of driveTaps) press(beat);
    const gates = [12,32,48,68];
    for (const [i,beat] of gates.entries()) {
      step(beat); expect(game.view).toMatchObject({portalBeat:beat,innerWorld:i%2 === 0});
    }
    step(90);
    expect(game.view).toMatchObject({state:GameState.Clear,beat:80,peakCombo:driveTaps.length+3,innerWorld:false});
    const final = {...game.view};
    game.playReplay(game.exportReplay());
    step(100);
    expect(game.view).toEqual(final);
  });

  it.each([demo,drive])('leaves the central beat of each camera crossing safe in $meta.title', chart => {
    const track = Track.parse(chart);
    for (const event of track.data.events.filter(e=>e.type === 'mirror_flip')) {
      const middle = event.beat + event.durationBeats/2;
      for (let b=Math.ceil(middle-0.5); b<=middle+0.5; b++) {
        expect(['normal','portal']).toContain(track.tiles[b].type);
        const flight = new Flight(); flight.launch(track,b,false);
        expect(flight.hazard).toBeNull();
      }
    }
  });
});

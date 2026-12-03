import { describe, expect, it } from 'vitest';
import demo from '../../public/charts/demo-01.json';
import { Track } from '@core/chart/Track';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun, type RunCue } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import { PLAYER_SIZE, TILE_WIDTH } from '@core/physics/Flight';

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

  it.each(['spike', 'gap'])('vaults %s over two beats with continuous motion', hazard => {
    const { game, step, press, cues } = setup(trackOf(0, hazard, 0));
    press(0, 45);
    step(1);
    expect(game.view).toMatchObject({ state: GameState.Playing, x: TILE_SPACING, y: 2.8, combo: 1 });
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

  it('stays above an elevated spike until the cube clears it on a downhill vault', () => {
    const track = Track.parse({ ...demo, tiles: [
      { beat: 0, elevation: 4 }, { beat: 1, type: 'spike', elevation: 5 }, { beat: 2, elevation: 0 },
    ] });
    const { game, step, press } = setup(track);
    press(0);
    for (let frame = 60; frame <= 140; frame++) {
      step(frame / 100);
      expect(game.view.y).toBeGreaterThan(5 * ELEVATION_STEP + 1.05);
    }
    step(2);
    expect(game.view).toMatchObject({ y: 0, state: GameState.Clear });
  });

  it.each([[-60, true], [-60.001, false], [-45, true], [90, true], [90.001, false]] as const)(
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

  it('keeps the judge window independent from the 60 ms action buffer', () => {
    const { game, step, press } = setup(trackOf(0, 0, 'gap', 0));
    press(1, -75);
    step(0.9);
    expect(game.view).toMatchObject({ judgment: 'GOOD', combo: 0 });
    step(2);
    expect(game.view).toMatchObject({ state: GameState.Dead, judgment: 'MISS' });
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

  it('plays the entire published demo identically with smooth and stalled rendering', () => {
    const track = Track.parse(demo);
    expect(track.lastBeat).toBeGreaterThanOrEqual(64);
    function play(framesPerBeat: number) {
      const { game, press, step } = setup(track);
      for (let beat = 0; beat < track.lastBeat; beat++) {
        const tile = track.tiles[beat];
        if (tile.type === 'gap' || tile.type === 'spike') continue;
        const next = track.tiles[beat + 1];
        if (next.type !== 'normal' || next.elevation > tile.elevation) press(beat, -35);
        for (let k = 0; k < framesPerBeat; k++) step(beat + k / framesPerBeat);
      }
      step(track.lastBeat + 1);
      return game.view;
    }
    const result = play(64);
    expect(result.state).toBe(GameState.Clear);
    expect(result.beat).toBe(track.lastBeat);
    expect(result.combo).toBeGreaterThan(10);
    expect(play(0)).toEqual(result);
  });
});

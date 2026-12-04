import { describe, expect, it, vi } from 'vitest';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { TrackSignals } from '@render/entities/TrackSignals';
import { InstanceBatch } from '@render/entities/InstanceBatch';
import { Platforms } from '@render/entities/Platforms';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { demoTaps } from '../fixtures/demoRoute';
import { Track } from '@core/chart/Track';
import { TrackCamera } from '@render/camera/TrackCamera';
import { InkDot, jellyHeight } from '@render/entities/InkDot';
import { MIRROR_Y, trackHeading, trackX, trackZ } from '@render/entities/Space';
import { ShowTrack } from '@render/ShowTrack';
import demo from '../../public/charts/demo-01.json';

describe('visual beat tracks', () => {
  it.each([false,true])('keeps every visible gate in a long dense chart (symmetry %s)', symmetry => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const track = Track.parse({...demo,tiles:Array.from({length:2048},(_,beat)=>({beat,type:'portal'}))});
      const signals = new TrackSignals(scene,track,symmetry);
      const state = {...new GameRun(track,new AudioClock({getCurrentTimeSec:()=>0})).view,
        beat:1024.25,x:2048.5,portalBeat:1024};
      signals.update(state,state.beat,-1,-1,0,0,0,false);
      const mesh = scene.meshes[0] as Mesh;
      const copies = symmetry ? 2 : 1;
      // Two rims per gate in [-6,+18], plus ten pairs of horizon bands and four transit streaks.
      expect(mesh.thinInstanceCount).toBe((25*2+20+4)*copies);
      const matrices = mesh.thinInstanceGetWorldMatrices();
      const lip = matrices[(20+48)*copies], d = (1024+18)*2;
      expect(lip.m[12]).toBeCloseTo(trackX(d-0.13),3);
      expect(lip.m[14]).toBeCloseTo(trackZ(d-0.13),3);
      expect(lip.m[6]).toBeCloseTo(-0.12*Math.sin(trackHeading(d)),5);
      expect(scene.meshes).toHaveLength(1);
    } finally { engine.dispose(); }
  });

  it('samples unordered, interrupted, simultaneous and instantaneous events without accumulating frames', () => {
    const show = new ShowTrack([
      { type: 'mirror_flip', beat: 6, durationBeats: 2, params: { angleDeg: -90 } },
      { type: 'color_theme', beat: 6, durationBeats: 0, params: { theme: 'amethyst' } },
      { type: 'mirror_flip', beat: 4, durationBeats: 4, params: {} },
      { type: 'camera_angle', beat: 2, durationBeats: 2, params: { angleDeg: 12 } },
      { type: 'ripple_pulse', beat: 3, durationBeats: 1, params: {} },
    ]);
    show.sample(200);
    expect(show.mirrorSide).toBeCloseTo(0);
    show.sample(7);
    expect(show.mirrorSide).toBeCloseTo((1-Math.cos(Math.PI/4))/2);
    show.sample(6);
    expect(show.mirrorSide).toBeCloseTo(0.5);
    expect(show.theme).toBe(1);
    show.sample(4);
    expect(show.angle).toBeCloseTo(Math.PI/15);
    expect(show.pulseAt(3)?.beat).toBe(3);
    expect(show.pulseAt(0)).toBeUndefined();
    show.sample(0);
    expect(show.theme).toBe(0);
  });

  it('previews a flip with two distinct pulses and clears the warning on seek', () => {
    const show = new ShowTrack([{type:'mirror_flip',beat:8,durationBeats:2,params:{}}]);
    show.sample(5.99); expect(show.warning).toBe(0);
    show.sample(6); expect(show.warning).toBe(1);
    show.sample(6.75); expect(show.warning).toBeLessThan(0.5);
    show.sample(7); expect(show.warning).toBe(1);
    show.sample(8); expect(show.warning).toBe(0);
    show.sample(10); expect(show.mirrorSide).toBe(1);
    show.sample(0); expect(show.warning).toBe(0);
  });

  it('closes the first takeoff ring on beat four, suppresses a skipped pad and batches the portal echoes', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine), track = Track.parse(demo);
      const signals = new TrackSignals(scene,track,true);
      const state = {...new GameRun(track,new AudioClock({getCurrentTimeSec:()=>0})).view};
      const add = vi.spyOn(InstanceBatch.prototype,'addTinted');
      function rings(beat: number, start: number, end: number, portal = -1, reduced = false) {
        state.beat = beat; state.x = beat*2; state.takeoffBeat = start; state.landingBeat = end; state.portalBeat = portal;
        add.mockClear();
        signals.update(state,beat,-1,-1,0,0,0,reduced);
        return add.mock.calls;
      }
      const aim = (b: number, start: number, end: number) => rings(b,start,end).filter(call => call[0]===trackX(8));
      const early = aim(2.25,2,3), late = aim(3.9,3,4), onBeat = aim(4,4,5);
      expect(early).toHaveLength(2);
      expect(early[1][3]).toBeGreaterThan(late[1][3]);
      expect(onBeat[1][3]).toBeCloseTo(onBeat[0][3]);
      expect(aim(3.8,3,5)).toHaveLength(0);
      state.mode = 'hardcore';
      expect(aim(3.9,3,4)).toHaveLength(0);
      const countBands = (portal: number,reduced: boolean) => rings(22.3,22,23,portal,reduced).length;
      expect(countBands(22,false)-countBands(-1,false)).toBe(4);
      expect(countBands(22,true)).toBe(countBands(-1,false));
      expect(scene.meshes).toHaveLength(1);
      expect(scene.meshes[0].hasThinInstances).toBe(true);
      add.mockRestore();
    } finally { engine.dispose(); }
  });

  it('recoils and restores only the struck tile and its paired reflection', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const platforms = new Platforms(scene,Track.parse(demo),new TransformNode('mirror',scene));
      const deck = scene.getMeshByName('bevelled glass');
      if (!(deck instanceof Mesh)) throw new Error('missing deck');
      const partial = vi.spyOn(deck,'thinInstancePartialBufferUpdate');
      const full = vi.spyOn(deck,'thinInstanceBufferUpdated');
      platforms.update(1.12,-1,0,1);
      expect(partial).toHaveBeenCalledTimes(1);
      const [,range,offset] = partial.mock.calls[0];
      if (!(range instanceof Float32Array)) throw new Error('expected a resident matrix pair');
      expect(offset).toBe(32);
      expect(range[13]).toBeLessThan(0);
      expect(range[29]).toBeCloseTo(2*MIRROR_Y-platforms.dip);
      platforms.update(1.6,-1,0,1);
      expect(range[13]).toBe(0);
      expect(full).not.toHaveBeenCalled();
    } finally { engine.dispose(); }
  });

  it('compresses at contact, stretches at takeoff and restores the sphere at the flight apex', () => {
    expect(jellyHeight(0)).toBeCloseTo(jellyHeight(1));
    expect(jellyHeight(0)).toBeLessThan(1);
    expect(jellyHeight(0.16)).toBeGreaterThan(1);
    expect(jellyHeight(0.5)).toBe(1);
  });

  it('reuses the deck and cone buffers for lift travel, retraction, falling shards and restart', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const track = Track.parse({...demo,tiles:['normal','pulse_spike','elevator','fragile','normal'].map((type,beat)=>({type,beat}))});
      const platforms = new Platforms(scene,track,new TransformNode('mirror',scene));
      const deck = scene.getMeshByName('bevelled glass') as Mesh, spike = scene.getMeshByName('vermilion glass') as Mesh;
      const transforms = deck._thinInstanceDataStorage.matrixData!;
      const cone = spike._thinInstanceDataStorage.matrixData!;
      const broken = new Uint8Array(5);
      const sample = (beat: number) => platforms.update(beat,-1,0,-1,0,-1,0,broken);
      sample(1.5); expect(cone[5]).toBeLessThan(0.1);
      sample(2); expect(cone[5]).toBe(1);
      expect(transforms[16*4+13]).toBeCloseTo(1.2);
      expect(transforms[16*5+13]).toBeCloseTo(2*MIRROR_Y-1.2);
      expect(deck.thinInstanceCount).toBe(12);
      broken[3]=1; sample(3.3);
      expect(deck.thinInstanceCount).toBe(20); // two halves plus four chips and their reflections
      expect(transforms[16*6+13]).toBeLessThan(0);
      sample(4.1); expect(deck.thinInstanceCount).toBe(8);
      broken.fill(0); sample(0);
      expect(deck.thinInstanceCount).toBe(12);
      expect(deck._thinInstanceDataStorage.matrixData).toBe(transforms);
      expect(transforms[16*6+13]).toBe(0);
    } finally { engine.dispose(); }
  });

  it('keeps the rendered feet on the analytic arc throughout the published flips and on retry', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const camera = new TrackCamera(scene, true);
      expect(camera.main.mode).toBe(Camera.PERSPECTIVE_CAMERA);
      expect(camera.mirror!.mode).toBe(Camera.PERSPECTIVE_CAMERA);
      const dot = new InkDot(scene);
      const body = scene.getMeshByName('little ink')!;
      const foot = new Vector3(0, -0.5, 0);
      const world = Vector3.Zero();
      const track = Track.parse(demo);
      const show = new ShowTrack(track.data.events);
      const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
      clock.configure(120, 0, 0, track.data.timingPoints);
      clock.start();
      const game = new GameRun(track, clock);
      game.restart();
      for (const beat of demoTaps) game.press(clock.getContextTimeAtBeat(beat));
      for (let i = 0; i <= track.lastBeat*16; i++) {
        const beat = i/16;
        game.update(clock.getContextTimeAtBeat(beat));
        const s = Object.freeze({ ...game.view });
        show.sample(beat);
        camera.update(s, show.mirrorSide, show.angle, 1);
        dot.update(s, camera.yaw);
        Vector3.TransformCoordinatesToRef(foot, body.computeWorldMatrix(true), world);
        expect(world.x).toBeCloseTo(trackX(s.x), 4);
        expect(world.z).toBeCloseTo(trackZ(s.x), 5);
        expect(world.y).toBeCloseTo(s.y, 5);
        expect(camera.mirror!.position.y + camera.main.position.y).toBeCloseTo(2*MIRROR_Y);
      }
      expect(game.view.state).toBe(GameState.Clear);
      expect(game.view.combo).toBe(demoTaps.length + 3);
      game.restart();
      game.update(clock.getContextTimeAtBeat(9));
      expect(game.view.death).toBe('spike');
    } finally { engine.dispose(); }
  });
});

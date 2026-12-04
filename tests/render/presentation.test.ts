import { describe, expect, it, vi } from 'vitest';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Platforms } from '@render/entities/Platforms';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { AudioClock } from '@core/clock/AudioClock';
import { GameRun } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { Track } from '@core/chart/Track';
import { TrackCamera } from '@render/camera/TrackCamera';
import { InkDot, jellyHeight } from '@render/entities/InkDot';
import { MIRROR_Y } from '@render/entities/Space';
import { ShowTrack } from '@render/ShowTrack';
import demo from '../../public/charts/demo-01.json';

describe('visual beat tracks', () => {
  it('samples unordered, interrupted, simultaneous and instantaneous events without accumulating frames', () => {
    const show = new ShowTrack([
      { type: 'mirror_flip', beat: 6, durationBeats: 2, params: { angleDeg: -90 } },
      { type: 'color_theme', beat: 6, durationBeats: 0, params: { theme: 'amethyst' } },
      { type: 'mirror_flip', beat: 4, durationBeats: 4, params: {} },
      { type: 'camera_angle', beat: 2, durationBeats: 2, params: { angleDeg: 12 } },
      { type: 'ripple_pulse', beat: 3, durationBeats: 1, params: {} },
    ]);
    show.sample(200);
    expect(show.roll).toBeCloseTo(0);
    show.sample(7);
    expect(show.roll).toBeCloseTo(Math.PI/4);
    show.sample(6);
    expect(show.roll).toBeCloseTo(Math.PI/2);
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
    show.sample(5.99); expect(show.warning).toBe(0); expect(show.flipBeat).toBe(8);
    show.sample(6); expect(show.warning).toBe(1);
    show.sample(6.75); expect(show.warning).toBeLessThan(0.5);
    show.sample(7); expect(show.warning).toBe(1);
    show.sample(8); expect(show.warning).toBe(0); expect(show.flipBeat).toBe(8);
    show.sample(10); expect(show.flipBeat).toBe(-1);
    show.sample(0); expect(show.warning).toBe(0);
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
      for (let i = 0; i <= track.lastBeat*16; i++) {
        const beat = i/16;
        if (i%16 === 0 && beat < track.lastBeat) {
          const now = track.tiles[beat], next = track.tiles[beat+1];
          if (now.type === 'normal' && (next.type !== 'normal' || next.elevation > now.elevation)) {
            game.press(clock.getContextTimeAtBeat(beat));
          }
        }
        game.update(clock.getContextTimeAtBeat(beat));
        const s = Object.freeze({ ...game.view });
        show.sample(beat);
        camera.update(s, show.roll, show.angle, 1);
        dot.update(s, camera.yaw);
        Vector3.TransformCoordinatesToRef(foot, body.computeWorldMatrix(true), world);
        expect(world.x).toBeCloseTo(s.x, 5);
        expect(world.y).toBeCloseTo(s.y, 5);
        expect(camera.mirror!.position.y + camera.main.position.y).toBeCloseTo(2*MIRROR_Y);
      }
      expect(game.view.state).toBe(GameState.Clear);
      expect(game.view.combo).toBe(22);
      game.restart();
      game.update(clock.getContextTimeAtBeat(9));
      expect(game.view.death).toBe('spike');
    } finally { engine.dispose(); }
  });
});

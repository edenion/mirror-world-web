import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { TrackCamera } from '@render/camera/TrackCamera';
import { MIRROR_Y, trackHeading, trackX, trackZ } from '@render/entities/Space';
import { surfaceY } from '@core/physics/Mechanisms';
import { Track } from '@core/chart/Track';
import { GameRun } from '@core/fsm/GameRun';
import { AudioClock } from '@core/clock/AudioClock';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import demo from '../../public/charts/demo-01.json';
import drive from '../../public/charts/demo-02.json';
import spiral from '../../public/charts/demo-03.json';

it.each([demo,drive,spiral])('fits the player and six tangent-aligned decks after resize and mid-flip ($meta.title)', chart => {
  const engine = new NullEngine();
  try {
    let w = 390, h = 844;
    engine.getRenderWidth = () => w; engine.getRenderHeight = () => h;
    const track = Track.parse(chart), scene = new Scene(engine);
    const view = new TrackCamera(scene,true);
    const run = new GameRun(track,new AudioClock({getCurrentTimeSec:()=>0}));
    const state = {...run.view};
    const distances: number[] = [];
    for (const size of [[390,844],[844,390],[1440,900],[360,800]]) {
      let max = 0;
      [w,h] = size; engine.onResizeObservable.notifyObservers(engine);
      view.update(state,0,0,1);
      const distance = Vector3.Distance(view.main.position,view.main.focus);
      const fov = view.main.fov;
      for (let b = 0; b < track.lastBeat; b += 0.49) {
        state.beat = b; state.x = b*TILE_SPACING; state.floorY = track.tiles[Math.floor(b)].elevation*ELEVATION_STEP;
        state.y = state.floorY+2.8;
        for (const side of [0,0.25,0.5,0.75,1]) {
          view.update(state,side,Math.sin(b)*0.30,1);
          expect(Vector3.Distance(view.main.position,view.main.focus)).toBeCloseTo(distance,9);
          expect(view.main.fov).toBe(fov);
          const matrix=view.main.getViewMatrix(true).multiply(view.main.getProjectionMatrix(true));
          const foot = new Vector3(trackX(state.x),state.floorY,trackZ(state.x));
          const floor = Vector3.TransformCoordinates(foot,matrix).y;
          foot.y++;
          expect(Vector3.TransformCoordinates(foot,matrix).y).toBeGreaterThan(floor);
          const project=(x:number,y:number,z:number)=>{
            const pos=Vector3.TransformCoordinates(new Vector3(x,y,z),matrix);
            max=Math.max(max,Math.abs(pos.x),Math.abs(pos.y));
          };
          project(trackX(state.x),state.y+0.62,trackZ(state.x));
          for(let i=Math.floor(b)+1;i<=Math.min(track.lastBeat,Math.floor(b)+6);i++){
            const tile=track.tiles[i], d=i*TILE_SPACING, y=surfaceY(tile,b), heading=trackHeading(d);
            const c=Math.cos(heading), s=Math.sin(heading);
            for(const side of [-0.85,0.85]) for(const depth of [-1.05,1.05]) {
              project(trackX(d)+side*c-depth*s,y,trackZ(d)+side*s+depth*c);
            }
            if(tile.type==='spike'||tile.type==='pulse_spike') project(trackX(d),y+1.05,trackZ(d));
          }
        }
      }
      // Compare the same fully populated, upright start view after each resize.
      view.update({...state, beat:0, x:0, y:0, floorY:0},0,0,1);
      distances.push(Vector3.Distance(view.main.position,view.main.focus));
      expect(max,`six-beat frustum at ${w}×${h}`).toBeLessThanOrEqual(1);
    }
    expect(distances[0]).toBeGreaterThan(distances[1]);
  } finally { engine.dispose(); }
});

it('banks around the rail at one distance and damps only the current deck height', () => {
  const engine = new NullEngine();
  try {
    const view = new TrackCamera(new Scene(engine),true);
    const state = {...new GameRun(Track.parse(demo),new AudioClock({getCurrentTimeSec:()=>0})).view};
    view.update(state,0,0,1);
    const eye = view.main.position.clone(), target = view.main.focus.clone();
    state.y = 12;
    view.update(state,0,0,1);
    expect(view.main.position.equals(eye)).toBe(true);
    view.update(state,1,0,1);
    expect(view.main.position.x).toBeCloseTo(eye.x);
    expect(view.main.position.y).toBeCloseTo(eye.y);
    expect(view.main.position.z - target.z).toBeCloseTo(target.z - eye.z);
    expect(view.main.upVector.equals(Vector3.UpReadOnly)).toBe(true);
    expect(view.mirror!.position.y).toBeCloseTo(2*MIRROR_Y-eye.y);

    state.floorY = 1.2; state.beat = 1;
    view.update(state,0,0,1);
    const rise = view.main.focus.y - target.y;
    expect(rise).toBeGreaterThan(0); expect(rise).toBeLessThan(1.2);
    view.reset();
    state.floorY = 0; state.beat = 0;
    view.update(state,0,0,1);
    for (let i=1; i<=60; i++) {
      state.beat = i/60; state.floorY = 1.2*state.beat;
      view.update(state,0,0,1);
    }
    expect(view.main.focus.y-target.y).toBeCloseTo(rise,8);
    view.reset(); view.update(state,0,0,1);
    expect(view.main.focus.y-target.y).toBeCloseTo(1.2);
  } finally { engine.dispose(); }
});

import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { TrackCamera } from '@render/camera/TrackCamera';
import { trackZ } from '@render/entities/Space';
import { Track } from '@core/chart/Track';
import { GameRun } from '@core/fsm/GameRun';
import { AudioClock } from '@core/clock/AudioClock';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import demo from '../../public/charts/demo-01.json';

it('fits the player and the next six tiles after live rotation, even mid-flip', () => {
  const engine = new NullEngine();
  try {
    let w = 390, h = 844;
    engine.getRenderWidth = () => w; engine.getRenderHeight = () => h;
    const track = Track.parse(demo), scene = new Scene(engine);
    const view = new TrackCamera(scene,true,track);
    const run = new GameRun(track,new AudioClock({getCurrentTimeSec:()=>0}));
    const state = {...run.view};
    const distances: number[] = [];
    let max = 0;
    for (const size of [[390,844],[844,390],[1440,900]]) {
      [w,h] = size; engine.onResizeObservable.notifyObservers(engine);
      for (let b = 0; b < track.lastBeat; b += 0.49) {
        state.beat = b; state.x = b*TILE_SPACING; state.floorY = track.tiles[Math.floor(b)].elevation*ELEVATION_STEP;
        state.y = state.floorY+2.8;
        for (const roll of [0,Math.PI/4, Math.PI/2, Math.PI, 1.5*Math.PI]) {
          view.update(state,roll,Math.sin(b)*0.30,1);
          const matrix=view.main.getViewMatrix(true).multiply(view.main.getProjectionMatrix(true));
          const project=(x:number,y:number,z:number)=>{
            const pos=Vector3.TransformCoordinates(new Vector3(x,y,z),matrix);
            max=Math.max(max,Math.abs(pos.x),Math.abs(pos.y));
          };
          project(state.x,state.y+0.62,trackZ(state.x));
          for(let i=Math.floor(b)+1;i<=Math.min(track.lastBeat,Math.floor(b)+6);i++){
            const tile=track.tiles[i], x=i*TILE_SPACING, y=tile.elevation*ELEVATION_STEP;
            for(const side of [-1,1]) for(const depth of [-1,1]) project(x+side*0.85,y,trackZ(x)+depth*1.05);
            if(tile.type==='spike')project(x,y+1.05,trackZ(x));
          }
        }
      }
      // Compare the same fully populated, upright start view after each resize.
      view.update({...state, beat:0, x:0, y:0, floorY:0},0,0,1);
      distances.push(Vector3.Distance(view.main.position,view.main.focus));
    }
    expect(max).toBeLessThanOrEqual(1);
    expect(distances[0]).toBeGreaterThan(distances[1]);
  } finally { engine.dispose(); }
});

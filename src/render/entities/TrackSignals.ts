import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Track } from '@core/chart/Track';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { Flight } from '@core/physics/Flight';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import { InstanceBatch } from './InstanceBatch';
import { trackZ } from './Space';

const TAU = Math.PI * 2;
const LEAD = 2.4;
const LATE = 0.25;
const BEHIND = 6;
const AHEAD = 18;
const WINDOW = BEHIND + 1 + AHEAD;
const HORIZON_CELLS = 5;
const STREAK_PAIRS = 2;

/** A split annular extrusion. Its rim also forms the lit lip of the distant floating columns. */
function bandMesh(scene: Scene): Mesh {
  const mesh = new Mesh('mirror signal bands', scene);
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], normals: number[] = [];
  const profile = [[1,-0.5,0.32], [1,0.5,0.79], [0.86,0.5,1], [0.86,-0.5,0.44]];
  for (let i=0; i<24; i++) {
    const first = positions.length/3;
    const a = TAU*i/24 + (i%6 === 0 ? 0.039 : 0);
    const b = TAU*(i+1)/24 - (i%6 === 5 ? 0.039 : 0);
    for (const [radius,y,light] of profile) {
      for (const angle of [a,b]) {
        positions.push(radius*Math.cos(angle),y,radius*Math.sin(angle));
        colors.push(light,light,light,1);
      }
    }
    for (let j=first; j<first+6; j+=2) indices.push(j,j+2,j+1, j+1,j+2,j+3);
  }
  VertexData.ComputeNormals(positions,indices,normals);
  const data = new VertexData();
  data.positions=positions; data.colors=colors; data.indices=indices; data.normals=normals;
  data.applyToMesh(mesh);
  const glass = new StandardMaterial('signal enamel',scene);
  glass.disableLighting = true;
  glass.backFaceCulling = false;
  glass.emissiveColor.set(1,1,1);
  mesh.material = glass;
  return mesh;
}

export class TrackSignals {
  private readonly batch: InstanceBatch;
  private readonly prompts: Uint8Array;

  constructor(scene: Scene, private readonly track: Track, symmetry: boolean) {
    this.prompts = new Uint8Array(track.tiles.length);
    const flight = new Flight();
    let gates = 0, maxGates = 0;
    for (let i=0; i<=track.lastBeat; i++) {
      const tile = track.tiles[i];
      if (i >= WINDOW && track.tiles[i-WINDOW].type === 'portal') gates--;
      if (tile.type === 'portal') maxGates = Math.max(maxGates, ++gates);
      if (i === track.lastBeat || tile.type === 'spike' || tile.type === 'gap') continue;
      flight.launch(track,i,false);
      if (flight.hazard === null && tile.type !== 'spring') continue;
      flight.launch(track,i,true);
      if (flight.hazard === null) this.prompts[i] = 1;
    }
    const maxPrompts = 1 + Math.floor(LEAD + LATE);
    const capacity = 2*(maxGates + maxPrompts + STREAK_PAIRS) + 4*HORIZON_CELLS;
    this.batch = new InstanceBatch(bandMesh(scene), capacity, symmetry);
    this.batch.enableColors();
  }

  update(s: Readonly<RunSnapshot>, beat: number, hit: number, landing: number, dip: number,
    mirrorSide: number, warning: number, reducedMotion: boolean): void {
    this.batch.count = 0;
    this.horizon(s.x, reducedMotion ? 0 : beat, mirrorSide, warning);
    const center = Math.floor(s.beat), last = Math.min(this.track.lastBeat,center+AHEAD);
    for (let i=Math.max(0,center-BEHIND); i<=last; i++) {
      const tile = this.track.tiles[i], x = i*TILE_SPACING;
      const y = tile.elevation*ELEVATION_STEP, z = trackZ(x);
      if (tile.type === 'portal') {
        const active = i === s.portalBeat && beat-i < 1.6;
        this.batch.addTinted(x-0.13,y+1.68,z,1.72,0.12,1.48,0.85,0.48,1.48,true);
        this.batch.addTinted(x+0.16,y+1.68,z,1.65,0.055,1.39,0.32,active ? 1.55 : 1.04,1.48,true);
      }
      if (!this.prompts[i] || i === hit || s.state === GameState.Dead || s.state === GameState.Clear) continue;
      const until = i-s.beat;
      if (until > LEAD || until < -LATE || (i < s.landingBeat && i !== s.takeoffBeat)) continue;
      const fraction = Math.max(0,until)/LEAD;
      const radius = 0.30 + 0.52*fraction;
      const top = y+0.037+(i === landing ? dip : 0);
      this.batch.addTinted(x,top,z,0.30,0.025,0.30,1.46,0.77,0.19);
      this.batch.addTinted(x,top+0.012,z,radius,0.032,radius,2.1,1.45+0.35*(1-fraction),0.62);
    }
    const age = beat-s.portalBeat;
    if (!reducedMotion && s.portalBeat >= 0 && age >= 0 && age < 1.5) {
      const tile = this.track.tiles[s.portalBeat], t = age/1.5;
      // Streaks widen down both sides of the passage, leaving the upcoming takeoff pad visible.
      for (let j=0; j<STREAK_PAIRS; j++) {
        const x = s.portalBeat*TILE_SPACING + 0.85*j + t*3.2;
        const spread = 1.30 + 0.29*j + 0.62*t;
        for (let bank=-1; bank<=1; bank+=2) {
          this.batch.addTinted(x,tile.elevation*ELEVATION_STEP+0.75+0.79*j+0.19*t,trackZ(x)+bank*spread,
            (0.68+0.38*j)*(1+0.65*t),0.055*(1-t),0.11, (0.57+0.37*j)*(1-t),1.28*(1-t),1.65*(1-t));
        }
      }
    }
    this.batch.upload();
  }

  private horizon(x: number, beat: number, side: number, warning: number): void {
    const cell = Math.floor(x/16);
    for (let i=cell-1; i<cell-1+HORIZON_CELLS; i++) {
      for (let bank=-1; bank<=1; bank+=2) {
        const variant = 0.5 + 0.5*Math.sin(i*4.3+bank*2.4);
        const px = i*16 + 6*bank, z = bank*(14+5*variant);
        const y = 2.7 + 2.4*variant + 0.13*Math.sin(TAU*(beat*0.25+variant));
        const h = 2.1 + 2.3*variant, r = 0.45+0.53*variant;
        this.batch.addTinted(px,y,z,r,h,r,0.08+0.10*side,0.22,0.31+0.08*side);
        this.batch.addTinted(px,y+h/2+0.19,z,r*1.22,0.080,r*1.22,
          0.21+0.31*side+0.16*warning,0.71-0.18*side,0.83+0.15*side);
      }
    }
  }
}

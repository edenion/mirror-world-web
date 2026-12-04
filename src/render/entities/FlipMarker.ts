import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { TILE_SPACING } from '@core/physics/Kinematics';
import { InstanceBatch } from './InstanceBatch';
import { MIRROR_Y, setEmission, trackZ } from './Space';

/** A broken mirror on the far bank marks the next camera flip in world space. */
export class FlipMarker {
  private readonly batch: InstanceBatch;
  private readonly enamel: StandardMaterial;
  private current = NaN;

  constructor(scene: Scene, symmetry: boolean) {
    const mesh = new Mesh('split mirror marker', scene);
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    // Each beveled rib carries a narrow highlight, a broad face and a dark return.
    function rib(x: number, y: number, endX: number, endY: number, width: number, depth: number): void {
      const length = Math.hypot(endX-x, endY-y);
      const nx = (y-endY)*width/length, ny = (endX-x)*width/length;
      const profile = [[-1,0.02],[-0.82,-0.13],[0.77,-0.14],[1,0.05]];
      const shades = [0.94,0.32,0.075];
      for (let side=0; side<3; side++) {
        const first = positions.length/3;
        const a=profile[side], b=profile[side+1], v=shades[side];
        positions.push(x+nx*a[0],y+ny*a[0],depth+a[1], endX+nx*a[0],endY+ny*a[0],depth+a[1],
          endX+nx*b[0],endY+ny*b[0],depth+b[1], x+nx*b[0],y+ny*b[0],depth+b[1]);
        for (let i=0; i<4; i++) colors.push(v, v, v, 1);
        indices.push(first,first+1,first+2, first,first+2,first+3);
      }
    }
    rib(-0.14,0.09,-2.31,2.55,0.19,-0.20);
    rib(-2.36,2.91,-0.25,5.72,0.17,-0.12);
    rib(0.13,5.94,2.42,3.14,0.20,0.18);
    rib(2.48,2.85,0.26,0.28,0.15,0.14);
    rib(-1.98,3.68,-0.47,5.70,0.035,-0.36);
    rib(2.11,2.63,0.61,0.84,0.035,0.32);
    const data=new VertexData(), normals: number[] = [];
    VertexData.ComputeNormals(positions,indices,normals);
    data.positions=positions; data.indices=indices; data.colors=colors; data.normals=normals;
    data.applyToMesh(mesh);
    this.enamel=new StandardMaterial('signal glass',scene);
    this.enamel.disableLighting=true;
    this.enamel.backFaceCulling=false;
    mesh.material=this.enamel;
    this.batch=new InstanceBatch(mesh,1,symmetry);
  }

  update(beat: number, warning: number, theme: number): void {
    if (beat !== this.current) {
      this.current=beat;
      this.batch.count=0;
      if (beat >= 0) {
        const x=beat*TILE_SPACING;
        this.batch.add(x,MIRROR_Y,trackZ(x)+8.5,1,1,1);
      }
      this.batch.upload();
    }
    setEmission(this.enamel,0.16+0.25*theme+0.84*warning,0.50-0.20*theme+0.20*warning,0.63-0.50*warning);
  }
}

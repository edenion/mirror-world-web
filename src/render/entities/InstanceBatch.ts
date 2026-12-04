import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { MIRROR_Y } from './Space';

const capacityError = new RangeError('轨道实例超过预分配的缓冲区。');

/** Main and reflected transforms share one submission in symmetry mode. */
export class InstanceBatch {
  private readonly matrices: Float32Array;
  private readonly ranges?: Float32Array[];
  private colors?: Float32Array;
  count = 0;

  constructor(private readonly mesh: Mesh, capacity: number, private readonly symmetry: boolean, movable = false) {
    const slots = capacity*(symmetry ? 2 : 1);
    this.matrices = new Float32Array(slots*16);
    for (let i=0;i<slots;i++) this.matrices[16*i+15] = 1;
    if (movable) {
      const stride = symmetry ? 32 : 16;
      this.ranges = Array.from({length:capacity}, (_,i) => this.matrices.subarray(i*stride,(i+1)*stride));
    }
    if (symmetry && mesh.material) mesh.material.backFaceCulling = false;
    mesh.metadata = {instanceBudget:slots};
    mesh.thinInstanceSetBuffer('matrix',this.matrices,16,false);
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.upload();
  }

  add(x:number,y:number,z:number,sx:number,sy:number,sz:number,heading=0,upright=false): void {
    if (this.count*16 >= this.matrices.length) throw capacityError;
    const c = Math.cos(heading), s = Math.sin(heading);
    this.write(x,y,z,sx,sy,sz,c,s,upright,1);
    if (this.symmetry) this.write(x,2*MIRROR_Y-y,z,sx,sy,sz,c,s,upright,-1);
  }

  private write(x:number,y:number,z:number,sx:number,sy:number,sz:number,c:number,s:number,upright:boolean,up:number): void {
    const k = this.count++*16;
    this.matrices[k] = upright ? 0 : sx*c;
    this.matrices[k+1] = upright ? sx*up : 0;
    this.matrices[k+2] = upright ? 0 : sx*s;
    this.matrices[k+4] = upright ? -sy*c : 0;
    this.matrices[k+5] = upright ? 0 : sy*up;
    this.matrices[k+6] = upright ? -sy*s : 0;
    this.matrices[k+8] = -sz*s; this.matrices[k+10] = sz*c;
    this.matrices[k+12] = x; this.matrices[k+13] = y; this.matrices[k+14] = z;
  }

  enableColors(): void {
    this.colors = new Float32Array(this.matrices.length / 4);
    this.mesh.thinInstanceSetBuffer('color',this.colors,4,false);
  }

  /** The same profiled band can lie on a deck, stand across the lane, or form a floating column. */
  addTinted(x:number,y:number,z:number,sx:number,sy:number,sz:number,r:number,g:number,b:number,upright=false,heading=0): void {
    const first = this.count;
    this.add(x,y,z,sx,sy,sz,heading,upright);
    const colors = this.colors!;
    for (let slot=first; slot<this.count; slot++) {
      const k = slot*4;
      colors[k] = r; colors[k+1] = g; colors[k+2] = b; colors[k+3] = 1;
    }
  }

  /** Update one platform or pylon in place, including its paired reflection. */
  moveY(slot: number, y: number, scaleY: number): void {
    const range = this.ranges![this.symmetry ? slot/2 : slot];
    range[5] = scaleY;
    range[13] = y;
    if (this.symmetry) {
      range[21] = -scaleY;
      range[29] = 2*MIRROR_Y-y;
    }
    this.mesh.thinInstancePartialBufferUpdate('matrix',range,slot*16);
  }

  upload(): void {
    this.mesh.isVisible = this.count > 0;
    this.mesh.thinInstanceCount = this.count;
    if (this.count) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      if (this.colors) this.mesh.thinInstanceBufferUpdated('color');
    }
  }
}

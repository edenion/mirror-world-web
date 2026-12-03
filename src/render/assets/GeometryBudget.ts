import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';

export const CHARACTER_TRIANGLES = 5000;
export const sceneLimit = (mobile: boolean) => mobile ? 60000 : 150000;

export function checkBudget(asset: number, scene: number, mobile: boolean): void {
  if (asset > CHARACTER_TRIANGLES) throw new Error('皮肤超过 5,000 三角面。');
  if (scene > sceneLimit(mobile)) throw new Error('场景超过同屏三角面预算。');
}

export function meshTriangles(mesh: AbstractMesh): number {
  return (mesh.getTotalIndices() || mesh.getTotalVertices()) / 3;
}

/** Conservative upper bound for every playhead position, including inactive instance slots and a full burst. */
export function sceneTriangles(scene: Scene, planar: boolean, glass: AbstractMesh): number {
  let total = 0;
  for (const mesh of scene.meshes) {
    const copies = planar && mesh !== glass && mesh.name !== 'contact shadow' ? 2 : 1;
    total += meshTriangles(mesh) * (mesh.metadata?.instanceBudget ?? 1) * copies;
  }
  for (const ps of scene.particleSystems) total += 2 * ps.getCapacity();
  return Math.ceil(total) + 12; // Full-screen triangles in the bloom/composite passes.
}

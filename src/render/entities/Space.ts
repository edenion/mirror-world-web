import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';

export const MIRROR_Y = -1.18;

// Only the depth axis bends. The playable width, surface height and beat centers stay exact.
export function trackZ(x: number): number { return 0.85 * Math.sin(x * 0.095); }

export function surface(scene: Scene, name: string, r: number, g: number, b: number,
  metallic: number, roughness: number): PBRMaterial {
  const material = new PBRMaterial(name, scene);
  material.albedoColor.set(r, g, b);
  material.metallic = metallic;
  material.roughness = roughness;
  material.maxSimultaneousLights = 2;
  return material;
}

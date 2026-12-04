import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';

export const MIRROR_Y = -1.18;

// Only the depth axis bends. The playable width, surface height and beat centers stay exact.
export function trackZ(x: number): number { return 2.45*Math.sin(x*0.17) + 0.52*Math.sin(x*0.095); }

/** Change only the emissive uniform so beat pulses can share a frozen material variant. */
export function setEmission(material: PBRMaterial | StandardMaterial, r: number, g: number, b: number): void {
  const color = material.emissiveColor;
  if (color.r === r && color.g === g && color.b === b) return;
  color.set(r,g,b);
  const buffer = material._uniformBuffer;
  if (material.isFrozen && buffer.useUbo && buffer.getBuffer()) {
    buffer.updateColor3('vEmissiveColor',color);
    buffer.update();
  }
}

export function surface(scene: Scene, name: string, r: number, g: number, b: number,
  metallic: number, roughness: number): PBRMaterial {
  const material = new PBRMaterial(name, scene);
  material.albedoColor.set(r, g, b);
  material.metallic = metallic;
  material.roughness = roughness;
  material.maxSimultaneousLights = 2;
  return material;
}

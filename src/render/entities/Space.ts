import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';

export const MIRROR_Y = -1.18;

// Parameterize by distance travelled: even at the tightest bend two metres still equal one beat.
const WAVELENGTH = 52;
const STEPS = 512;
const ds = WAVELENGTH / STEPS;
const centerX = new Float64Array(STEPS + 1), centerZ = new Float64Array(STEPS + 1);
export function trackHeading(distance: number): number {
  return 1.02 * Math.sin(distance * (2 * Math.PI / WAVELENGTH));
}
for (let i = 0; i < STEPS; i++) {
  const heading = trackHeading((i + 0.5) * ds);
  centerX[i+1] = centerX[i] + ds * Math.cos(heading);
  centerZ[i+1] = centerZ[i] + ds * Math.sin(heading);
}
centerZ[STEPS] = 0;
function coordinate(distance: number, axis: Float64Array): number {
  const lap = Math.floor(distance / WAVELENGTH);
  const sample = (distance - lap * WAVELENGTH) / ds;
  const i = Math.min(STEPS - 1, Math.floor(sample));
  return lap * axis[STEPS] + axis[i] + (axis[i+1] - axis[i]) * (sample - i);
}
export function trackX(distance: number): number { return coordinate(distance, centerX); }
export function trackZ(distance: number): number { return coordinate(distance, centerZ); }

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

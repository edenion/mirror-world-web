import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';

/** Bake two strip lights into a small mipmapped environment for the lacquer and metal. */
export function lightStudio(scene: Scene): HemisphericLight {
  const sky = new HemisphericLight('skylight', new Vector3(-0.2, 1, -0.4), scene);
  sky.intensity = 0.72;
  sky.groundColor.set(0.07,0.16,0.22);
  const key = new DirectionalLight('key light', new Vector3(0.45, -1, 0.55), scene);
  key.intensity = 1.62;
  key.diffuse.set(0.77,0.94,1);
  const n = 32, faces: Uint8Array[] = [];
  const direction = Vector3.Zero();
  for (let face = 0; face < 6; face++) {
    const data = new Uint8Array(n*n*4);
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const u = (col+0.5)*2/n - 1, v = (row+0.5)*2/n - 1;
        switch (face) {
          case 0: direction.set(1,-v,-u); break;
          case 1: direction.set(-1,-v,u); break;
          case 2: direction.set(u,1,v); break;
          case 3: direction.set(u,-1,-v); break;
          case 4: direction.set(u,-v,1); break;
          default: direction.set(-u,-v,-1);
        }
        direction.normalize();
        const strip = Math.exp(-120*(direction.y - 0.48 + direction.x*0.25)**2);
        const panel = Math.exp(-36*(direction.z + 0.52)**2 - 8*(direction.y-0.55)**2);
        const light = Math.min(1, 0.045 + 0.18*Math.max(0,direction.y) + 0.77*strip + 0.83*panel);
        const i = (row*n+col)*4;
        data[i] = light*215;
        data[i+1] = light*239;
        data[i+2] = light*255;
        data[i+3] = 255;
      }
    }
    faces.push(data);
  }
  scene.environmentTexture = new RawCubeTexture(scene, faces, n, Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  scene.environmentTexture.name = 'polar studio';
  return sky;
}

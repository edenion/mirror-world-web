import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import { NORMAL_JUMP_HEIGHT, sampleBeatKinematics } from '@core/physics/Kinematics';

export async function createBeatScene(engine: AbstractEngine): Promise<(beat: number) => void> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.035, 0.052, 0.085, 1);
  scene.detachControl();
  const camera = new FreeCamera('camera', new Vector3(4.8, 3.7, -6.2), scene);
  camera.setTarget(new Vector3(0, 0.65, 0));
  function fitCamera(): void {
    camera.fovMode = engine.getRenderWidth() < engine.getRenderHeight()
      ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
  }
  fitCamera();
  engine.onResizeObservable.add(fitCamera);
  const light = new HemisphericLight('skylight', new Vector3(-0.6, 1, -0.3), scene);
  light.groundColor.set(0.1, 0.15, 0.22);

  const ground = CreateGround('ground', { width: 5, height: 5 }, scene);
  const floor = new StandardMaterial('floor', scene);
  floor.diffuseColor.set(0.18, 0.24, 0.31);
  floor.specularColor.set(0, 0, 0);
  ground.material = floor;
  ground.freezeWorldMatrix();

  const cube = CreateBox('beat-cube', { size: 1 }, scene);
  const ink = new StandardMaterial('pulse', scene);
  ink.diffuseColor.set(0.10, 0.53, 0.61);
  cube.material = ink;
  const sample = { x: 0, y: 0, phase: 0 };
  await scene.whenReadyAsync();

  return function render(beat: number): void {
    sampleBeatKinematics(Math.max(0, beat), 0, NORMAL_JUMP_HEIGHT, sample);
    cube.position.y = 0.5 + sample.y;
    const flash = beat < 0 ? 0 : Math.max(0, 1 - 5 * sample.phase);
    ink.emissiveColor.set(0.03 + 0.82 * flash, 0.10 + 0.85 * flash, 0.15 + 0.80 * flash);
    scene.render();
  };
}

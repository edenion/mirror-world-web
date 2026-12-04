import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { PLAYER_SIZE } from '@core/physics/Flight';
import { surface, trackHeading, trackX, trackZ } from './Space';
import { InstanceBatch } from './InstanceBatch';

const DROPS = 8;
const DROP_STEP = 0.061;

// Neutral at the apex of either flight. Both ends of adjacent arcs meet compressed.
export function jellyHeight(phase: number): number {
  const contact = Math.max(0, 1 - Math.min(phase, 1 - phase) / 0.095);
  const takeoff = Math.max(0, 1 - Math.abs(phase - 0.16) / 0.16);
  return 1 - 0.27 * contact * contact + 0.35 * takeoff * takeoff * (3 - 2 * takeoff);
}

export class InkDot {
  blinkOffset = 1;
  private readonly root: TransformNode;
  private readonly eyes: TransformNode;
  private readonly reflection?: TransformNode;
  private readonly reflectedEyes?: TransformNode;
  private accessory?: TransformNode;
  private reflectedAccessory?: TransformNode;
  private readonly trail: InstanceBatch;
  private readonly history = new Float32Array(DROPS*2);
  private head = 0;
  private filled = 0;
  private nextDrop = 0;
  private previousBeat = -Infinity;
  private previousX = 0;
  private previousY = 0;

  constructor(scene: Scene, mirrorRoot?: TransformNode) {
    this.root = new TransformNode('ink pose', scene);
    // The ellipsoid fits inside the logical width even at maximum squash.
    const body = CreateSphere('little ink', { diameter: 1, segments: 22 }, scene);
    body.parent = this.root;
    const ink = surface(scene,'midnight lacquer',0.024,0.036,0.072,0.34,0.13);
    ink.environmentIntensity = 1.8;
    body.material = ink;
    const droplet = CreateSphere('ink wake',{diameter:1,segments:6},scene);
    const wake = surface(scene,'liquid ink',0.025,0.09,0.15,0.45,0.18);
    wake.emissiveColor.set(0.014,0.055,0.079);
    droplet.material = wake;
    this.trail = new InstanceBatch(droplet,DROPS,!!mirrorRoot);
    this.eyes = new TransformNode('gaze', scene);
    this.eyes.parent = this.root;
    const eye = CreateSphere('left eye', { diameter: 1, segments: 8 }, scene);
    eye.scaling.set(0.23, 0.35, 0.17);
    eye.position.x = -0.146;
    const white = surface(scene, 'porcelain eyes', 0.94, 0.99, 1, 0, 0.34);
    white.emissiveColor.set(0.63,0.82,0.92);
    eye.material = white;
    const right = eye.clone('right eye', null, true);
    right.position.x = 0.146;
    // Both eyes blink together. Keep them independent of the body in one draw.
    const eyes = Mesh.MergeMeshes([eye, right], true)!;
    eyes.name = 'porcelain eyes';
    eyes.parent = this.eyes;

    if (mirrorRoot) {
      this.reflection = new TransformNode('reflected ink pose', scene);
      this.reflection.parent = mirrorRoot;
      body.clone('reflected ink', this.reflection, true);
      this.reflectedEyes = this.eyes.clone('reflected gaze', this.reflection)!;
    }
  }

  public attachAccessory(asset: AssetContainer): void {
    const socket = new TransformNode('crown socket', this.root.getScene());
    socket.parent = this.root;
    const roots = asset.rootNodes.slice();
    asset.addAllToScene();
    for (const node of roots) node.parent = socket;
    this.accessory = socket;
    if (this.reflection) this.reflectedAccessory = socket.clone('reflected crown socket', this.reflection)!;
  }

  public wearCrown(enabled: boolean): void {
    this.accessory?.setEnabled(enabled);
    this.reflectedAccessory?.setEnabled(enabled);
  }

  resetTrail(): void {
    this.previousBeat = -Infinity;
    this.filled = this.head = this.trail.count = 0;
    this.trail.upload();
  }

  private updateTrail(s: Readonly<RunSnapshot>, height: number): void {
    if (s.state !== GameState.Playing) {
      if (s.state !== GameState.Paused && this.filled) this.resetTrail();
      return;
    }
    if (s.beat === this.previousBeat) return;
    const dt = s.beat-this.previousBeat;
    if (dt <= 0 || dt > DROPS*DROP_STEP) {
      this.filled = 0;
      this.nextDrop = s.beat;
      this.previousX = s.x;
      this.previousY = height;
    }
    while (this.nextDrop <= s.beat) {
      const f = dt > 0 && dt <= DROPS*DROP_STEP ? 1-(s.beat-this.nextDrop)/dt : 1;
      this.history[2*this.head] = this.previousX+(s.x-this.previousX)*f;
      this.history[2*this.head+1] = this.previousY+(height-this.previousY)*f;
      this.head = (this.head+1)%DROPS;
      this.filled = Math.min(DROPS,this.filled+1);
      this.nextDrop += DROP_STEP;
    }
    this.previousX = s.x;
    this.previousY = height;
    this.previousBeat = s.beat;
    this.trail.count = 0;
    for (let k=0;k<this.filled;k++) {
      const slot = (this.head-1-k+DROPS)%DROPS;
      const size = 0.28*(1-k/DROPS);
      const x = this.history[2*slot];
      this.trail.add(trackX(x),this.history[2*slot+1],trackZ(x),size*1.18,size,size,trackHeading(x));
    }
    this.trail.upload();
  }

  public update(s: Readonly<RunSnapshot>, cameraYaw: number): void {
    const height = s.state === GameState.Menu ? 1 : jellyHeight(s.phase);
    const width = PLAYER_SIZE * 0.85 / Math.sqrt(height);
    const diameter = PLAYER_SIZE * height;
    this.root.position.set(trackX(s.x), s.y + diameter / 2, trackZ(s.x));
    this.root.scaling.set(width, diameter, width);
    this.updateTrail(s,s.y+diameter*0.47);
    const blink = Math.abs((s.beat + this.blinkOffset) % 7 - 3.5);
    this.eyes.scaling.y = Math.min(1, 0.12 + blink * 11);
    const gaze = cameraYaw - 0.21;
    this.eyes.rotation.y = gaze;
    this.eyes.position.set(-0.453*Math.sin(gaze), 0.08 + 0.047*Math.sin(s.phase*Math.PI*2), -0.453*Math.cos(gaze));
    const visible = s.state !== GameState.Dead;
    if (this.root.isEnabled() !== visible) this.root.setEnabled(visible);
    if (this.reflection && this.reflectedEyes) {
      this.reflection.position.copyFrom(this.root.position);
      this.reflection.scaling.copyFrom(this.root.scaling);
      this.reflectedEyes.position.copyFrom(this.eyes.position);
      this.reflectedEyes.rotation.y = gaze;
      this.reflectedEyes.scaling.copyFrom(this.eyes.scaling);
      if (this.reflection.isEnabled() !== visible) this.reflection.setEnabled(visible);
    }
  }
}

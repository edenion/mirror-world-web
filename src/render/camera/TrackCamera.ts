import { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { MIRROR_Y, trackZ } from '../entities/Space';
import type { Track } from '@core/chart/Track';
import { ELEVATION_STEP } from '@core/physics/Kinematics';

class LookCamera extends Camera {
  readonly focus = Vector3.Zero();
  private readonly view = Matrix.Identity();

  public override _getViewMatrix(): Matrix {
    Matrix.LookAtLHToRef(this.position, this.focus, this.upVector, this.view);
    return this.view;
  }
}

export class TrackCamera {
  readonly main: LookCamera;
  readonly mirror?: LookCamera;
  readonly mirrorProjection = Matrix.Identity();
  private readonly forward = Vector3.Zero();
  private readonly right = Vector3.Zero();
  private readonly up = Vector3.Zero();
  private aspect = 1;
  private lastAspect = 0;
  private lastRoll = NaN;
  private dx = 0;
  private dz = 0;
  private dy = 8.9;
  private readonly heightReach: number;
  yaw = 0;

  constructor(scene: Scene, planar: boolean, track?: Track) {
    // Bound just the local elevation changes that can appear together in a six-beat view.
    let levels = 0;
    if (track) {
      for (let i = 0; i < track.tiles.length; i++) {
        for (let j = i+1; j < Math.min(i+9,track.tiles.length); j++) {
          levels = Math.max(levels, Math.abs(track.tiles[j].elevation-track.tiles[i].elevation));
        }
      }
    }
    this.heightReach = Math.max(3.3, levels * ELEVATION_STEP + 1.2);
    this.main = new LookCamera('track camera', Vector3.Zero(), scene);
    if (planar) this.mirror = new LookCamera('virtual eye below the glass', Vector3.Zero(), scene, false);
    for (const camera of scene.cameras) {
      camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
      camera.minZ = 0.05;
      camera.maxZ = 110;
    }
    const engine = scene.getEngine();
    const fit = (): void => { this.aspect = engine.getRenderWidth(true) / Math.max(1, engine.getRenderHeight(true)); };
    fit();
    const observer = engine.onResizeObservable.add(fit);
    scene.onDisposeObservable.addOnce(() => observer.remove());
  }

  public update(s: Readonly<RunSnapshot>, roll: number, angle: number, shakeAge: number): void {
    const camera = this.main;
    const portrait = this.aspect < 1;
    const yaw = (portrait ? 1.05 : 0.56) + angle;
    if (this.lastRoll !== roll || this.yaw !== yaw || this.lastAspect !== this.aspect) {
      this.orient(yaw, roll, portrait);
    }
    const cx = s.x + 5.6;
    const shake = Math.max(0, 1 - shakeAge / 0.48);
    camera.focus.set(cx + Math.sin(74 * shakeAge) * 0.09 * shake,
      s.floorY + 0.55 + Math.sin(101 * shakeAge) * 0.07 * shake, trackZ(cx));
    camera.position.set(camera.focus.x - this.dx, camera.focus.y + this.dy, camera.focus.z - this.dz);
    const mirror = this.mirror;
    if (!mirror) return;
    mirror.position.set(camera.position.x, 2*MIRROR_Y - camera.position.y, camera.position.z);
    mirror.focus.set(camera.focus.x, 2*MIRROR_Y - camera.focus.y, camera.focus.z);
    mirror.getViewMatrix().multiplyToRef(mirror.getProjectionMatrix(), this.mirrorProjection);
  }

  private orient(yaw: number, roll: number, portrait: boolean): void {
    this.yaw = yaw;
    this.lastRoll = roll;
    this.lastAspect = this.aspect;
    const distance = portrait ? 18 : 16;
    this.dx = distance*Math.sin(yaw);
    this.dz = distance*Math.cos(yaw);
    this.dy = distance * (8.9 / 16);
    const camera = this.main;
    this.forward.set(this.dx, -this.dy, this.dz).normalize();
    Vector3.CrossToRef(Vector3.UpReadOnly, this.forward, this.right).normalize();
    Vector3.CrossToRef(this.forward, this.right, this.up);
    const sn = Math.sin(roll);
    const cs = Math.cos(roll);
    camera.upVector.set(this.up.x*cs + this.right.x*sn, this.up.y*cs, this.up.z*cs + this.right.z*sn);
    // Orthographic FOV equivalents. Project the six-beat envelope onto both rolled screen axes.
    const up = camera.upVector;
    const horizontal = 7.3*Math.abs(this.right.x*cs - this.up.x*sn)
      + this.heightReach*Math.abs(this.up.y*sn) + 1.65*Math.abs(this.right.z*cs - this.up.z*sn);
    const vertical = 7.3*Math.abs(up.x) + this.heightReach*Math.abs(up.y) + 1.65*Math.abs(up.z);
    const halfH = Math.max(4.05, horizontal / this.aspect, vertical);
    camera.orthoLeft = -halfH * this.aspect;
    camera.orthoRight = -camera.orthoLeft;
    camera.orthoTop = halfH;
    camera.orthoBottom = -halfH;
    if (!this.mirror) return;
    const mirror = this.mirror;
    mirror.upVector.set(camera.upVector.x, -camera.upVector.y, camera.upVector.z);
    mirror.orthoLeft = camera.orthoLeft;
    mirror.orthoRight = camera.orthoRight;
    mirror.orthoTop = halfH;
    mirror.orthoBottom = -halfH;
  }
}

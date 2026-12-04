import { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { MIRROR_Y, trackHeading, trackX, trackZ } from '../entities/Space';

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
  private distance = 0;
  private baseYaw = 0;
  private heading = 0;
  private previousHeading = 0;
  private lastBeat = NaN;
  private previousFloor = 0;
  private ground = 0;
  yaw = 0;

  constructor(scene: Scene, planar: boolean) {
    this.main = new LookCamera('track camera', Vector3.Zero(), scene);
    if (planar) {
      this.mirror = new LookCamera('virtual eye below the glass', Vector3.Zero(), scene, false);
      this.mirror.upVector.set(0, -1, 0);
    }
    for (const camera of scene.cameras) {
      camera.mode = Camera.PERSPECTIVE_CAMERA;
      camera.minZ = 0.08;
      camera.maxZ = 150;
    }
    const engine = scene.getEngine();
    const resize = (): void => {
      const aspect = engine.getRenderWidth(true) / Math.max(1, engine.getRenderHeight(true));
      const portrait = aspect < 1;
      const fov = portrait ? 1.00 : 0.80;
      this.baseYaw = portrait ? 1.14 : 0.74;
      this.distance = Math.max(18.0, 6.4 / (Math.tan(fov / 2) * aspect) + 3);
      this.main.fov = fov;
      if (this.mirror) this.mirror.fov = fov;
    };
    resize();
    const observer = engine.onResizeObservable.add(resize);
    scene.onDisposeObservable.addOnce(() => observer.remove());
  }

  public reset(): void { this.lastBeat = NaN; }

  public update(s: Readonly<RunSnapshot>, side: number, angle: number, shakeAge: number): void {
    const delta = s.beat - this.lastBeat;
    const tangent = trackHeading(s.x);
    if (!Number.isFinite(delta) || delta < 0) { this.ground = s.floorY; this.heading = tangent; }
    else if (delta > 0) {
      // Exact damped response to a linear ground-height ramp over this beat interval.
      const u = 4 * delta, response = -Math.expm1(-u);
      this.ground += (this.previousFloor - this.ground) * response + (s.floorY - this.previousFloor) * (1 - response / u);
      this.heading += (this.previousHeading - this.heading) * response + (tangent - this.previousHeading) * (1 - response / u);
    }
    this.previousFloor = s.floorY;
    this.previousHeading = tangent;
    this.lastBeat = s.beat;
    this.orient(angle, side);
    // Frame the chord between player and preview, even when the rail curves away from its tangent.
    const camera = this.main, ahead = s.x + 11.2;
    const cx = (trackX(s.x) + trackX(ahead)) * 0.5;
    const cz = (trackZ(s.x) + trackZ(ahead)) * 0.5;
    const shake = Math.max(0, 1 - shakeAge / 0.48);
    camera.focus.set(cx + Math.sin(74 * shakeAge) * 0.065 * shake,
      this.ground + 0.95 + Math.sin(101 * shakeAge) * 0.045 * shake, cz);
    camera.position.set(camera.focus.x - this.distance * this.forward.x,
      camera.focus.y - this.distance * this.forward.y, camera.focus.z - this.distance * this.forward.z);
    const mirror = this.mirror;
    if (mirror) {
      mirror.position.set(camera.position.x, 2 * MIRROR_Y - camera.position.y, camera.position.z);
      mirror.focus.set(camera.focus.x, 2 * MIRROR_Y - camera.focus.y, camera.focus.z);
      mirror.getViewMatrix().multiplyToRef(mirror.getProjectionMatrix(), this.mirrorProjection);
    }
  }

  private orient(angle: number, side: number): void {
    // Pan through the trailing view between banks. World up is fixed, including halfway across.
    const nearYaw = this.baseYaw + angle;
    this.yaw = nearYaw + (Math.PI - 2 * nearYaw) * side - this.heading;
    const pitch = 0.49 + 0.11 * 4 * side * (1 - side);
    const horizontal = Math.cos(pitch);
    this.forward.set(horizontal * Math.sin(this.yaw), -Math.sin(pitch), horizontal * Math.cos(this.yaw));
  }
}

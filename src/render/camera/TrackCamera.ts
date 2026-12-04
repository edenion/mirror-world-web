import { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { MIRROR_Y, trackZ } from '../entities/Space';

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
  private lastAngle = NaN;
  private lastRoll = NaN;
  private lastBeat = NaN;
  private previousFloor = 0;
  private ground = 0;
  yaw = 0;

  constructor(scene: Scene, planar: boolean) {
    this.main = new LookCamera('track camera', Vector3.Zero(), scene);
    if (planar) this.mirror = new LookCamera('virtual eye below the glass', Vector3.Zero(), scene, false);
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
      this.distance = Math.max(15.6, 6.4 / (Math.tan(fov / 2) * aspect) + 3);
      this.main.fov = fov;
      if (this.mirror) this.mirror.fov = fov;
      this.lastAngle = NaN;
    };
    resize();
    const observer = engine.onResizeObservable.add(resize);
    scene.onDisposeObservable.addOnce(() => observer.remove());
  }

  public reset(): void { this.lastBeat = NaN; }

  public update(s: Readonly<RunSnapshot>, roll: number, angle: number, shakeAge: number): void {
    if (this.lastRoll !== roll || this.lastAngle !== angle) this.orient(angle, roll);
    const delta = s.beat - this.lastBeat;
    if (!Number.isFinite(delta) || delta < 0) this.ground = s.floorY;
    else if (delta > 0) {
      // Exact damped response to a linear ground-height ramp over this beat interval.
      const u = 4 * delta, response = -Math.expm1(-u);
      this.ground += (this.previousFloor - this.ground) * response + (s.floorY - this.previousFloor) * (1 - response / u);
    }
    this.previousFloor = s.floorY;
    this.lastBeat = s.beat;
    const camera = this.main, cx = s.x + 5.0;
    const shake = Math.max(0, 1 - shakeAge / 0.48);
    camera.focus.set(cx + Math.sin(74 * shakeAge) * 0.065 * shake,
      this.ground + 0.95 + Math.sin(101 * shakeAge) * 0.045 * shake, trackZ(cx));
    camera.position.set(camera.focus.x - this.distance * this.forward.x,
      camera.focus.y - this.distance * this.forward.y, camera.focus.z - this.distance * this.forward.z);
    const mirror = this.mirror;
    if (mirror) {
      mirror.position.set(camera.position.x, 2 * MIRROR_Y - camera.position.y, camera.position.z);
      mirror.focus.set(camera.focus.x, 2 * MIRROR_Y - camera.focus.y, camera.focus.z);
      mirror.getViewMatrix().multiplyToRef(mirror.getProjectionMatrix(), this.mirrorProjection);
    }
  }

  private orient(angle: number, roll: number): void {
    this.lastAngle = angle;
    this.lastRoll = roll;
    const yaw = this.baseYaw + angle, pitch = 0.49;
    const along = Math.sin(yaw) * Math.cos(pitch), side = Math.cos(yaw) * Math.cos(pitch);
    const rise = Math.sin(pitch), radius = Math.hypot(side, rise);
    // Orbit the longitudinal rail axis on the upper semicircle. Both banks see the playable deck.
    const c = Math.cos(roll), across = side * c - 0.20 * rise * Math.sin(roll);
    const down = Math.sqrt(radius * radius - across * across);
    this.forward.set(along, -down, across);
    this.yaw = Math.atan2(along, across);
    // Project the rail onto the image plane, then bank between the two mirrored horizons.
    const bank = Math.atan2(along * rise, side) * c;
    const cb = Math.cos(bank), sb = Math.sin(bank);
    const up = this.main.upVector;
    up.set(radius * sb, (across * cb + along * down * sb) / radius,
      (down * cb - along * across * sb) / radius);
    if (this.mirror) this.mirror.upVector.set(up.x, -up.y, up.z);
  }
}

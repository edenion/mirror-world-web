import { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { MIRROR_Y, trackZ } from '../entities/Space';
import type { Track } from '@core/chart/Track';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';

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
  private readonly screenRight = Vector3.Zero();
  private aspect = 1;
  private lastAspect = 0;
  private lastRoll = NaN;
  private tanX = 1;
  private tanY = 1;
  yaw = 0;

  constructor(scene: Scene, planar: boolean, private readonly track?: Track) {
    this.main = new LookCamera('track camera', Vector3.Zero(), scene);
    if (planar) this.mirror = new LookCamera('virtual eye below the glass', Vector3.Zero(), scene, false);
    for (const camera of scene.cameras) {
      camera.mode = Camera.PERSPECTIVE_CAMERA;
      camera.minZ = 0.08;
      camera.maxZ = 150;
    }
    const engine = scene.getEngine();
    const fit = (): void => { this.aspect = engine.getRenderWidth(true) / Math.max(1,engine.getRenderHeight(true)); };
    fit();
    const observer = engine.onResizeObservable.add(fit);
    scene.onDisposeObservable.addOnce(() => observer.remove());
  }

  public update(s: Readonly<RunSnapshot>, roll: number, angle: number, shakeAge: number): void {
    const camera = this.main, portrait = this.aspect < 1;
    const yaw = (portrait ? 1.12 : 0.74) + angle;
    if (this.lastRoll !== roll || this.yaw !== yaw || this.lastAspect !== this.aspect) this.orient(yaw,roll,portrait);
    const cx = s.x + 4.7;
    const shake = Math.max(0,1-shakeAge/0.48);
    camera.focus.set(cx+Math.sin(74*shakeAge)*0.065*shake, s.floorY+0.76+Math.sin(101*shakeAge)*0.045*shake, trackZ(cx));
    const minimum = portrait ? 14 : 11.6;
    let distance = Math.max(minimum,this.fitDistance(s.x,s.floorY+1.65,trackZ(s.x),1.9),
      this.fitDistance(s.x,s.y+0.32,trackZ(s.x),0.38));
    if (this.track) {
      const start = Math.floor(s.beat), fraction = s.beat-start;
      const end = Math.min(start+7,this.track.lastBeat);
      for (let i = start; i <= end; i++) {
        const tile = this.track.tiles[i], x = i*TILE_SPACING;
        const required = this.fitDistance(x,tile.elevation*ELEVATION_STEP+0.22,trackZ(x),1.43);
        // Fade in the seventh tile so crossing an integer beat never snaps the lens outwards.
        const weight = i === start+7 ? fraction : i === start ? 1-fraction : 1;
        distance = Math.max(distance,minimum+(required-minimum)*weight);
      }
    }
    camera.position.set(camera.focus.x-distance*this.forward.x,camera.focus.y-distance*this.forward.y,
      camera.focus.z-distance*this.forward.z);
    const mirror = this.mirror;
    if (mirror) {
      mirror.position.set(camera.position.x,2*MIRROR_Y-camera.position.y,camera.position.z);
      mirror.focus.set(camera.focus.x,2*MIRROR_Y-camera.focus.y,camera.focus.z);
      mirror.getViewMatrix().multiplyToRef(mirror.getProjectionMatrix(),this.mirrorProjection);
    }
  }

  private fitDistance(x: number,y: number,z: number,radius: number): number {
    const camera = this.main, right = this.screenRight, up = camera.upVector, f = this.forward;
    x -= camera.focus.x; y -= camera.focus.y; z -= camera.focus.z;
    const h = Math.abs(x*right.x+y*right.y+z*right.z)+radius;
    const v = Math.abs(x*up.x+y*up.y+z*up.z)+radius;
    return Math.max(h/this.tanX,v/this.tanY) - (x*f.x+y*f.y+z*f.z) + radius;
  }

  private orient(yaw: number, roll: number, portrait: boolean): void {
    this.yaw = yaw; this.lastRoll = roll; this.lastAspect = this.aspect;
    const camera = this.main;
    camera.fov = portrait ? 0.99 : 0.78;
    this.tanY = Math.tan(camera.fov/2)*0.91;
    this.tanX = this.tanY*this.aspect;
    this.forward.set(Math.sin(yaw),-0.54,Math.cos(yaw)).normalize();
    Vector3.CrossToRef(Vector3.UpReadOnly,this.forward,this.right).normalize();
    Vector3.CrossToRef(this.forward,this.right,this.up);
    const cs = Math.cos(roll), sn = Math.sin(roll);
    camera.upVector.set(this.up.x*cs+this.right.x*sn,this.up.y*cs,this.up.z*cs+this.right.z*sn);
    Vector3.CrossToRef(camera.upVector,this.forward,this.screenRight);
    if (this.mirror) {
      this.mirror.fov = camera.fov;
      this.mirror.upVector.set(camera.upVector.x,-camera.upVector.y,camera.upVector.z);
    }
  }
}

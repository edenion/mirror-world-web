import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { GPUParticleSystem } from '@babylonjs/core/Particles/gpuParticleSystem';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import '@babylonjs/core/Particles/computeShaderParticleSystem';
import '@babylonjs/core/Particles/webgl2ParticleSystem';
import type { Scene } from '@babylonjs/core/scene';
import type { Track } from '@core/chart/Track';
import { GameState } from '@core/fsm/GameState';
import type { RunSnapshot } from '@core/fsm/GameRun';
import { PLAYER_SIZE, TILE_WIDTH } from '@core/physics/Flight';
import { TILE_SPACING } from '@core/physics/Kinematics';
import { surfaceY } from '@core/physics/Mechanisms';
import { trackHeading, trackX, trackZ } from './Space';

function sprite(scene: Scene, star: boolean): RawTexture {
  const n = 32, pixels = new Uint8Array(n*n*4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = Math.abs((x+0.5)*2/n - 1), dy = Math.abs((y+0.5)*2/n - 1);
      const radius = star ? (Math.sqrt(dx)+Math.sqrt(dy))**2 : Math.hypot(dx, dy);
      const i = (y*n+x)*4;
      pixels[i] = pixels[i+1] = pixels[i+2] = 255;
      if (!star) {
        const glint = Math.exp(-22*((dx-0.36)**2+(dy-0.50)**2));
        const edge = Math.max(0,radius-0.62);
        pixels[i] = 15+118*glint+125*edge;
        pixels[i+1] = 32+150*glint+175*edge;
        pixels[i+2] = 44+166*glint+185*edge;
      }
      pixels[i+3] = 255 * Math.max(0, Math.min(1, (1-radius)*4));
    }
  }
  const texture = RawTexture.CreateRGBATexture(pixels, n, n, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
  texture.hasAlpha = true;
  return texture;
}

type Particles = ParticleSystem | GPUParticleSystem;

export class Impacts {
  readonly mode: 'compute' | 'transform-feedback' | 'cpu-pool';
  private readonly ink: Particles;
  private readonly stars: Particles;
  private readonly inkOrigin = Vector3.Zero();
  private readonly starOrigin = Vector3.Zero();
  private readonly shadow;
  private readonly shadowMat;
  private lastBeat = 0;
  private inkUntil = -1;
  private starsUntil = -1;

  constructor(scene: Scene, private readonly track: Track) {
    const caps = scene.getEngine().getCaps();
    this.mode = caps.supportComputeShaders ? 'compute' : caps.supportTransformFeedbacks ? 'transform-feedback' : 'cpu-pool';
    const round = sprite(scene, false);
    const make = (name: string, star: boolean): Particles => {
      const ps = this.mode === 'cpu-pool' ? new ParticleSystem(name, 64, scene) :
        new GPUParticleSystem(name, { capacity: 64, randomTextureSize: 128, emitRateControl: true }, scene);
      ps.particleTexture = star ? sprite(scene, true) : round;
      ps.emitter = star ? this.starOrigin : this.inkOrigin;
      ps.createBoxEmitter(new Vector3(-2.9, 1.0, -2.1), new Vector3(2.9, 3.5, 2.1),
        new Vector3(-0.10, 0, -0.09), new Vector3(0.10, 0.045, 0.09));
      ps.emitRate = 0;
      ps.manualEmitCount = 0;
      ps.minLifeTime = star ? 0.22 : 0.18;
      ps.maxLifeTime = star ? 0.64 : 0.55;
      ps.minSize = star ? 0.20 : 0.085;
      ps.maxSize = star ? 0.47 : 0.22;
      ps.gravity.set(0, star ? -3 : -10, 0);
      ps.blendMode = star ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
      ps.color1 = star ? new Color4(0.47,1.8,2.2,1) : new Color4(0.72,0.91,1,1);
      ps.color2 = star ? new Color4(2.1,1.56,0.85,1) : new Color4(0.42,0.73,0.89,1);
      ps.colorDead = new Color4(ps.color1.r, ps.color1.g, ps.color1.b, 0);
      ps.start();
      return ps;
    };
    this.ink = make('ink spray', false);
    this.stars = make('perfect stars', true);
    this.shadow = CreateGround('contact shadow', { width: 1, height: 1 }, scene);
    this.shadow.alphaIndex = 2;
    this.shadowMat = new StandardMaterial('contact penumbra', scene);
    this.shadowMat.disableLighting = true;
    this.shadowMat.emissiveColor.set(0.05, 0.13, 0.18);
    this.shadowMat.opacityTexture = round;
    this.shadow.material = this.shadowMat;
  }

  /** Fill CPU particle stock / GPU buffers before the first input. Expire in place on retry. */
  public warm(): void {
    this.ink.manualEmitCount = this.stars.manualEmitCount = 64;
    this.stepOffscreen(this.ink, 0.001);
    this.stepOffscreen(this.stars, 0.001);
    this.reset();
  }

  private stepOffscreen(ps: Particles, dt: number): void {
    ps.updateSpeed = dt;
    ps.animate(true);
    if (ps instanceof GPUParticleSystem) ps.render(true, true);
    ps.updateSpeed = 0;
  }

  public reset(): void {
    this.ink.manualEmitCount = this.stars.manualEmitCount = 0;
    this.stepOffscreen(this.ink, 2);
    this.stepOffscreen(this.stars, 2);
    this.lastBeat = 0;
    this.inkUntil = this.starsUntil = -1;
  }

  public splash(x: number, y: number, dead: boolean): void {
    this.inkOrigin.set(trackX(x), y + (dead ? PLAYER_SIZE/2 : 0.04), trackZ(x));
    this.ink.minEmitPower = dead ? 1.4 : 0.68;
    this.ink.maxEmitPower = dead ? 2.1 : 1.08;
    this.ink.manualEmitCount = dead ? 56 : 16;
  }

  public perfect(x: number, y: number): void {
    this.starOrigin.set(trackX(x), y + 0.16, trackZ(x));
    this.stars.manualEmitCount = 18;
  }

  public update(s: Readonly<RunSnapshot>, effectBeat: number, landing: number, dip: number): void {
    if (this.ink.manualEmitCount > 0) this.inkUntil = effectBeat + this.ink.maxLifeTime;
    if (this.stars.manualEmitCount > 0) this.starsUntil = effectBeat + this.stars.maxLifeTime;
    // Submit the frame that expires the last particle, then skip empty GPU dispatches/draws.
    this.ink.layerMask = this.lastBeat <= this.inkUntil ? 0x0fffffff : 0;
    this.stars.layerMask = this.lastBeat <= this.starsUntil ? 0x0fffffff : 0;
    this.ink.updateSpeed = this.stars.updateSpeed = Math.min(2, Math.max(0, effectBeat - this.lastBeat));
    this.lastBeat = effectBeat;
    const index = Math.round(s.x / TILE_SPACING);
    const tile = this.track.tiles[index];
    const clearance = TILE_WIDTH/2 - Math.abs(s.x - index*TILE_SPACING);
    this.shadow.isVisible = s.state !== GameState.Dead && tile?.type !== 'gap' && !s.brokenTiles[index] && clearance > 0.035;
    if (!this.shadow.isVisible) return;
    const y = surfaceY(tile,s.beat) + (index === landing ? dip : 0);
    const height = Math.max(0, s.y - y);
    const width = Math.min(2*clearance, 0.56 + height*0.16);
    this.shadow.position.set(trackX(s.x), y+0.008, trackZ(s.x));
    this.shadow.rotation.y = -trackHeading(s.x);
    this.shadow.scaling.set(width, 1, width*0.87);
    this.shadowMat.alpha = 0.32 / (1 + height);
  }
}

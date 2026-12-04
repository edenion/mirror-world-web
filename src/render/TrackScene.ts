import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import type { Track } from '@core/chart/Track';
import type { RunCue, RunSnapshot } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { TILE_SPACING } from '@core/physics/Kinematics';
import { surfaceY } from '@core/physics/Mechanisms';
import { ShowTrack } from './ShowTrack';
import { TrackCamera } from './camera/TrackCamera';
import { Impacts } from './entities/Impacts';
import { InkDot } from './entities/InkDot';
import { TrackSignals } from './entities/TrackSignals';
import { Platforms } from './entities/Platforms';
import { MIRROR_Y } from './entities/Space';
import { MirrorFloor } from './pipeline/MirrorFloor';
import { buildMirrorGraph } from './pipeline/MirrorGraph';
import { RenderStats } from './pipeline/RenderStats';
import { lightStudio } from './pipeline/StudioLight';
import { checkBudget, meshTriangles, sceneLimit, sceneTriangles } from './assets/GeometryBudget';

export class TrackScene {
  private readonly scene: Scene;
  private readonly sky;
  private readonly cameras: TrackCamera;
  private readonly show: ShowTrack;
  private readonly player: InkDot;
  private readonly platforms: Platforms;
  private readonly signals: TrackSignals;
  private readonly impacts: Impacts;
  private readonly floor: MirrorFloor;
  private hit = -1;
  private perfect = -1;
  private landing = -1;
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private lightingTheme = -1;
  private lightingRealm = -1;
  readonly stats?: RenderStats;
  redraw = true;
  private crown?: Promise<void>;
  private wantsCrown = false;
  private readonly baseTriangles: number;
  private readonly mobile = matchMedia('(pointer: coarse)').matches;
  private assetTriangles = 0;

  constructor(engine: AbstractEngine, private readonly track: Track, planar: boolean) {
    const scene = this.scene = new Scene(engine);
    scene.detachControl();
    scene.skipPointerMovePicking = true;
    scene.clearColor.set(0.021,0.047,0.085,1);
    this.sky = lightStudio(scene);
    let mirrorRoot: TransformNode | undefined;
    if (!planar) {
      mirrorRoot = new TransformNode('reflection across glass', scene);
      mirrorRoot.scaling.y = -1;
      mirrorRoot.position.y = 2*MIRROR_Y;
      mirrorRoot.freezeWorldMatrix();
    }
    this.show = new ShowTrack(track.data.events);
    this.cameras = new TrackCamera(scene, planar);
    this.platforms = new Platforms(scene, track, mirrorRoot);
    this.signals = new TrackSignals(scene, track, !!mirrorRoot);
    this.player = new InkDot(scene, mirrorRoot);
    this.impacts = new Impacts(scene, track);
    this.floor = new MirrorFloor(scene, planar, this.cameras.mirrorProjection);
    this.baseTriangles = sceneTriangles(scene, planar, this.floor.mesh);
    checkBudget(0, this.baseTriangles, this.mobile);
    if (import.meta.env.DEV || new URLSearchParams(location.search).get('stats') === '1') {
      this.stats = new RenderStats(engine, planar, this.impacts.mode);
    }
  }

  public get flipWarning(): number { return this.show.warning; }

  public publishStats(): void {
    if (this.stats) {
      Object.assign(window, { mirrorPerf: this.stats, mirrorBudget: () => ({
        skinTriangles: this.wantsCrown ? this.assetTriangles : 0,
        sceneUpperBound: this.baseTriangles + (this.wantsCrown ? this.assetTriangles * 2 : 0), limit: sceneLimit(this.mobile),
      }) });
    }
  }

  public async setCrown(enabled: boolean): Promise<void> {
    this.wantsCrown = enabled;
    if (enabled) {
      this.crown ??= this.loadAccessory().catch(error => { this.crown = undefined; throw error; });
      await this.crown;
    }
    if (this.scene.isDisposed) return;
    this.player.wearCrown(this.wantsCrown);
    this.redraw = true;
  }

  private async loadAccessory(): Promise<void> {
    const { loadCrown } = await import('./assets/loadCrown');
    if (this.scene.isDisposed) return;
    const asset = await loadCrown(this.scene);
    try {
      if (this.scene.isDisposed) { asset.dispose(); return; }
      const triangles = asset.meshes.reduce((count, mesh) => count + meshTriangles(mesh), 0);
      checkBudget(triangles, this.baseTriangles + 2 * triangles, this.mobile);
      this.player.attachAccessory(asset);
      this.assetTriangles = triangles;
    } catch (error) { asset.dispose(); throw error; }
  }

  public async prepare(s: Readonly<RunSnapshot>): Promise<void> {
    this.update(s, 0);
    this.platforms.update(0, 0, 0);
    await buildMirrorGraph(this.scene, this.cameras, this.floor, () => { this.redraw = true; });
    this.platforms.update(0, -1, 0);
    for (const material of this.scene.materials) {
      if (material instanceof PBRMaterial || (material instanceof StandardMaterial && material.disableLighting
        && !material.opacityTexture)) material.freeze();
    }
    this.impacts.warm();
  }

  public cue(cue: RunCue, s: Readonly<RunSnapshot>): void {
    switch (cue) {
      case 'jump':
        // A late input can be judged between beats. The award belongs to its takeoff tile.
        this.hit = Math.floor(s.beat);
        break;
      case 'perfect':
        this.perfect = this.hit;
        this.impacts.perfect(this.hit*TILE_SPACING, surfaceY(this.track.tiles[this.hit],s.beat));
        break;
      case 'crumble':
        this.impacts.splash(s.x,s.y-0.12,false);
        break;
      case 'boost':
        this.impacts.perfect(s.x,s.y);
        break;
      case 'land':
      case 'spring':
      case 'clear':
        this.landing = Math.round(s.beat);
        this.impacts.splash(s.x,s.y,false);
        break;
      case 'dead':
        this.impacts.splash(s.x,s.y,true);
        break;
    }
  }

  public reset(seed = 0): void {
    this.player.blinkOffset = 1 + (seed % 997) / 997;
    this.hit = this.perfect = this.landing = -1;
    this.cameras.reset();
    this.player.resetTrail();
    this.impacts.reset();
    this.stats?.reset();
  }

  public dispose(): void { this.scene.dispose(); }

  private update(s: Readonly<RunSnapshot>, effectBeat: number): void {
    this.show.sample(s.beat);
    const side = this.show.mirrorSide;
    const portalAge = effectBeat - s.portalBeat;
    const transit = s.portalBeat >= 0 && portalAge >= 0 && portalAge < 1.5
      ? Math.min(1,portalAge/0.15)*(1-portalAge/1.5)**2 : 0;
    const theme = (this.show.theme + (0.86-this.show.theme)*side)*(1-transit);
    const f = s.portalBeat < 0 ? 1 : Math.min(1,Math.max(0,portalAge/0.65));
    const blend = f*f*(3-2*f);
    const inner = s.innerWorld ? blend : 1-blend;
    if (theme !== this.lightingTheme || inner !== this.lightingRealm) {
      this.lightingTheme = theme;
      this.lightingRealm = inner;
      this.scene.clearColor.set(0.021+0.042*theme+0.12*inner,0.047-0.012*theme-0.018*inner,0.085+0.026*theme,1);
      this.sky.diffuse.set(0.67+0.19*theme+0.26*inner,0.88-0.25*theme-0.20*inner,1-0.19*inner);
      this.sky.groundColor.set(0.07+0.32*inner,0.16-0.10*inner,0.22);
    }
    const shakeAge = s.state === GameState.Dead ? effectBeat-s.beat : 1;
    const reduced = this.motion.matches;
    this.cameras.update(s,reduced ? 0 : side,reduced ? 0 : this.show.angle,reduced ? 1 : shakeAge);
    this.player.update(s, this.cameras.yaw);
    this.platforms.update(effectBeat,this.hit,theme,this.landing,this.show.warning,this.perfect,inner,s.brokenTiles,s.beat);
    this.signals.update(s,effectBeat,this.hit,this.landing,this.platforms.dip,side,this.show.warning,reduced);
    this.floor.update(effectBeat, theme, this.show.pulseAt(s.beat), this.perfect, s.portalBeat, inner);
    this.impacts.update(s, effectBeat, this.landing, this.platforms.dip);
  }

  public render(s: Readonly<RunSnapshot>, effectBeat: number): void {
    this.update(s, effectBeat);
    if (this.stats) this.scene.getEngine()._drawCalls.fetchNewFrame();
    this.scene.render(false, true);
    this.redraw = false;
  }
}

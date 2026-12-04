import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { FrameGraph } from '@babylonjs/core/FrameGraph/frameGraph';
import { backbufferColorTextureHandle } from '@babylonjs/core/FrameGraph/frameGraphTypes';
import { FrameGraphBloomTask } from '@babylonjs/core/FrameGraph/Tasks/PostProcesses/bloomTask';
import { FrameGraphObjectRendererTask } from '@babylonjs/core/FrameGraph/Tasks/Rendering/objectRendererTask';
import { FrameGraphClearTextureTask } from '@babylonjs/core/FrameGraph/Tasks/Texture/clearTextureTask';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackCamera } from '../camera/TrackCamera';
import type { MirrorFloor } from './MirrorFloor';

export async function buildMirrorGraph(scene: Scene, cameras: TrackCamera, floor: MirrorFloor,
  resized: () => void): Promise<void> {
  const graph = new FrameGraph(scene);
  const textures = graph.textureManager;
  const caps = graph.engine.getCaps();
  const hdr = caps.textureHalfFloatRender && caps.textureHalfFloatLinearFiltering;

  function objects(name: string, camera: Camera, meshes: AbstractMesh[], scale: number, main: boolean) {
    const size = { width: scale, height: scale };
    const clear = new FrameGraphClearTextureTask(name + ' clear', graph);
    clear.targetTexture = textures.createRenderTargetTexture(name, {
      size, sizeIsPercentage: true, options: { types: [main && hdr ? Constants.TEXTURETYPE_HALF_FLOAT : Constants.TEXTURETYPE_UNSIGNED_BYTE] },
    });
    clear.depthTexture = textures.createRenderTargetTexture(name + ' depth', {
      size, sizeIsPercentage: true, options: { formats: [Constants.TEXTUREFORMAT_DEPTH32_FLOAT], types: [Constants.TEXTURETYPE_FLOAT] },
    });
    clear.color = main ? scene.clearColor : new Color4(0, 0, 0, 0);
    clear.clearDepth = true;
    clear.clearStencil = false;
    graph.addTask(clear);
    const draw = new FrameGraphObjectRendererTask(name, graph, scene, { doNotChangeAspectRatio: true });
    draw.targetTexture = clear.outputTexture;
    draw.depthTexture = clear.outputDepthTexture;
    draw.camera = camera;
    draw.objectList = { meshes, particleSystems: main ? scene.particleSystems : [] };
    draw.renderParticles = main;
    draw.renderSprites = false;
    draw.isMainObjectRenderer = main;
    graph.addTask(draw);
    return draw;
  }

  let reflected: FrameGraphObjectRendererTask | undefined;
  if (cameras.mirror) {
    // Everything in this list is above the plane. Excluding the glass also prevents feedback.
    const coarse = matchMedia('(pointer: coarse)').matches;
    // Prioritize reflected terrain, threats and the player's silhouette on touch devices.
    // The signal marker and fine details remain visible in the full-resolution main pass.
    const reflectedDetails = new Set(['ink wake', 'spring chevrons', 'porcelain eyes', 'split mirror marker']);
    const aboveGlass = (mesh: AbstractMesh) => mesh !== floor.mesh && mesh.name !== 'contact shadow'
      && !(coarse && reflectedDetails.has(mesh.name));
    const meshes = scene.meshes.filter(aboveGlass);
    scene.onNewMeshAddedObservable.add(mesh => {
      if (aboveGlass(mesh) && !meshes.includes(mesh)) meshes.push(mesh);
    });
    scene.onMeshRemovedObservable.add(mesh => {
      const index = meshes.indexOf(mesh);
      if (index >= 0) meshes.splice(index, 1);
    });
    reflected = objects('planar reflection', cameras.mirror, meshes, 75, false);
  }
  const main = objects('mirror world', cameras.main, scene.meshes, 100, true);
  if (reflected) {
    const handle = reflected.outputTexture;
    main.dependencies = new Set([handle]);
    let sampler: BaseTexture | undefined;
    main.onTexturesAllocatedObservable.add(context => {
      sampler?.dispose();
      const texture = textures.getTextureFromHandle(handle)!;
      texture.incrementReferences();
      sampler = new BaseTexture(scene, texture);
      sampler.wrapU = sampler.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      context.setTextureSamplingMode(handle, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      floor.material.setTexture('reflection', sampler);
    });
  }
  const bloom = new FrameGraphBloomTask('phosphor bloom', graph, 0.53, 48, 0.67, hdr, 0.35);
  bloom.sourceTexture = main.outputTexture;
  bloom.targetTexture = backbufferColorTextureHandle;
  graph.addTask(bloom);
  scene.frameGraph = graph;
  await graph.buildAsync();

  // Percentage-sized attachments must be reallocated together, including the reflection sampler.
  let rebuilding = false, pending = false;
  const rebuild = async (): Promise<void> => {
    if (rebuilding) { pending = true; return; }
    rebuilding = true;
    try {
      do {
        pending = false;
        await graph.buildAsync(false);
      } while (pending && !scene.isDisposed);
      resized();
    } finally { rebuilding = false; }
  };
  const resize = graph.engine.onResizeObservable.add(rebuild);
  const restore = graph.engine.onContextRestoredObservable.add(rebuild);
  scene.onDisposeObservable.addOnce(() => { resize.remove(); restore.remove(); });
}

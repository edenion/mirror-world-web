import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core/Engines';

/**
 * WebGPU 优先初始化，不支持时自动降级至 WebGL2
 */
export async function createGraphicsEngine(canvas: HTMLCanvasElement): Promise<AbstractEngine> {
  const webGpuSupported = await WebGPUEngine.IsSupportedAsync;
  if (webGpuSupported) {
    const webgpu = new WebGPUEngine(canvas, {
      antialias: true,
      powerPreference: 'high-performance',
    });
    await webgpu.initAsync();
    return webgpu;
  }

  return new Engine(canvas, true, {
    preserveDrawingBuffer: false,
    stencil: true,
    powerPreference: 'high-performance',
  });
}

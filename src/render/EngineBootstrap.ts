import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Engine } from '@babylonjs/core/Engines/engine';
import '@babylonjs/core/Engines/Extensions/engine.multiRender';
import glslang from '@babylonjs/core/assets/glslang/glslang.js?url';
import glslangWasm from '@babylonjs/core/assets/glslang/glslang.wasm?url';
import twgsl from '@babylonjs/core/assets/twgsl/twgsl.js?url';
import twgslWasm from '@babylonjs/core/assets/twgsl/twgsl.wasm?url';

/**
 * WebGPU 优先初始化，不支持时自动降级至 WebGL2
 */
export async function createGraphicsEngine(canvas: HTMLCanvasElement, forceWebGL = false): Promise<AbstractEngine> {
  if (!forceWebGL && 'gpu' in navigator && navigator.gpu) {
    try {
      const { WebGPUEngine } = await import('@babylonjs/core/Engines/webgpuEngine');
      // Some browsers expose navigator.gpu on machines without a usable adapter.
      if (await WebGPUEngine.IsSupportedAsync) {
        await Promise.all([
          import('@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender'),
          import('@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader'),
        ]);
        return await WebGPUEngine.CreateAsync(canvas, {
          antialias: true, powerPreference: 'high-performance', audioEngine: false,
          glslangOptions: { jsPath: glslang, wasmPath: glslangWasm },
          twgslOptions: { jsPath: twgsl, wasmPath: twgslWasm },
        });
      }
    } catch (error) {
      console.warn('[MirrorWorld] WebGPU 初始化失败，切换到 WebGL2。', error);
      // A canvas that already acquired a GPU context cannot switch context types.
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
  }

  // Avoid a multisample framebuffer resolve on the software WebGL2 fallback.
  const engine = new Engine(canvas, false, {
    audioEngine: false,
    preserveDrawingBuffer: false,
    stencil: true,
    powerPreference: 'high-performance',
  });
  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new Error('此设备需要支持 WebGPU 或 WebGL2。');
  }
  return engine;
}

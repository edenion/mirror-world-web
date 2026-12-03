import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { DracoDecoder } from '@babylonjs/core/Meshes/Compression/dracoDecoder';
import { KhronosTextureContainer2 } from '@babylonjs/core/Misc/khronosTextureContainer2';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_draco_mesh_compression';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_basisu';
import '@babylonjs/core/Materials/Textures/Loaders/ktxTextureLoader';
import type { Scene } from '@babylonjs/core/scene';
import dracoJs from '@babylonjs/core/assets/Draco/draco_wasm_wrapper_gltf.js?url';
import dracoWasm from '@babylonjs/core/assets/Draco/draco_decoder_gltf.wasm?url';
import fallback from '@babylonjs/core/assets/Draco/draco_decoder_gltf.js?url';
import decoder from 'babylonjs-ktx2decoder/babylon.ktx2Decoder.js?url';
import astc from '@babylonjs/ktx2decoder/wasm/uastc_astc.wasm?url';
import bc7 from '@babylonjs/ktx2decoder/wasm/uastc_bc7.wasm?url';
import rgba from '@babylonjs/ktx2decoder/wasm/uastc_rgba8_unorm_v2.wasm?url';
import srgb from '@babylonjs/ktx2decoder/wasm/uastc_rgba8_srgb_v2.wasm?url';
import r8 from '@babylonjs/ktx2decoder/wasm/uastc_r8_unorm.wasm?url';
import rg8 from '@babylonjs/ktx2decoder/wasm/uastc_rg8_unorm.wasm?url';
import msc from '@babylonjs/ktx2decoder/wasm/msc_basis_transcoder.js?url';
import mscWasm from '@babylonjs/ktx2decoder/wasm/msc_basis_transcoder.wasm?url';
import zstd from '@babylonjs/ktx2decoder/wasm/zstddec.wasm?url';

const local = (url: string) => new URL(url, document.baseURI).href;
// Blob workers resolve relative URLs against their own origin. Give every codec an absolute local URL.
DracoDecoder.DefaultConfiguration = { wasmUrl: local(dracoJs), wasmBinaryUrl: local(dracoWasm), fallbackUrl: local(fallback) };
KhronosTextureContainer2.URLConfig = {
  jsDecoderModule: local(decoder), wasmUASTCToASTC: local(astc), wasmUASTCToBC7: local(bc7),
  wasmUASTCToRGBA_UNORM: local(rgba), wasmUASTCToRGBA_SRGB: local(srgb), wasmUASTCToR8_UNORM: local(r8),
  wasmUASTCToRG8_UNORM: local(rg8), jsMSCTranscoder: local(msc), wasmMSCTranscoder: local(mscWasm), wasmZSTDDecoder: local(zstd),
};

export function loadCrown(scene: Scene) {
  return LoadAssetContainerAsync(import.meta.env.BASE_URL + 'models/facet-crown.glb', scene);
}

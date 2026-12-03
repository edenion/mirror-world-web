import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkBudget, sceneLimit } from '@render/assets/GeometryBudget';

describe('shipped crown and scene budgets', () => {
  it('embeds a real Draco primitive and a mipmapped KTX2 texture within the character budget', () => {
    const glb = readFileSync(fileURLToPath(new URL('../../public/models/facet-crown.glb',import.meta.url)));
    expect(glb.toString('ascii',0,4)).toBe('glTF'); expect(glb.readUInt32LE(4)).toBe(2);
    expect(glb.readUInt32LE(8)).toBe(glb.length);
    const end = 20 + glb.readUInt32LE(12);
    const doc = JSON.parse(glb.toString('utf8',20,end));
    expect(doc.extensionsRequired).toEqual(expect.arrayContaining(['KHR_draco_mesh_compression','KHR_texture_basisu']));
    const prim = doc.meshes[0].primitives[0];
    const compressed = doc.bufferViews[prim.extensions.KHR_draco_mesh_compression.bufferView];
    const base = end + 8;
    expect(glb.toString('ascii',base+compressed.byteOffset,base+compressed.byteOffset+5)).toBe('DRACO');
    const texture = doc.textures[doc.materials[prim.material].pbrMetallicRoughness.baseColorTexture.index];
    const img = doc.images[texture.extensions.KHR_texture_basisu.source];
    const offset = base + (doc.bufferViews[img.bufferView].byteOffset ?? 0);
    expect(img.mimeType).toBe('image/ktx2'); expect(glb.toString('ascii',offset+1,offset+7)).toBe('KTX 20');
    expect(glb.readUInt32LE(offset+40)).toBeGreaterThan(1);
    expect(doc.accessors[prim.indices].count/3).toBe(240);
  });
  it('rejects budgets above the desktop, mobile or single-model limits', () => {
    expect(()=>checkBudget(5000,sceneLimit(true),true)).not.toThrow();
    expect(()=>checkBudget(5001,5001,false)).toThrow(/皮肤/);
    expect(()=>checkBudget(240,60001,true)).toThrow(/场景/);
    expect(()=>checkBudget(240,150001,false)).toThrow(/场景/);
  });
});

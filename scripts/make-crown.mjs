// Build a single mesh with an enamel band and six raised facets. Units are relative to the ink sphere.
import { Document, NodeIO, Accessor } from '@gltf-transform/core';
import { KHRDracoMeshCompression, KHRTextureBasisu } from '@gltf-transform/extensions';
import draco from 'draco3dgltf';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const binary = join(dirname(require.resolve('@gpu-tex-enc/basis/package.json')), 'bin',
  process.platform + '-' + process.arch, process.platform === 'win32' ? 'basisu.exe' : 'basisu');
const temp = await mkdtemp(join(tmpdir(), 'mirror-crown-'));
try {
  // Uncompressed TGA as the encoder input. The GLB embeds only the resulting mipmapped KTX2.
  const size = 64, tga = Buffer.alloc(18 + 3 * size * size);
  tga[2] = 2; tga.writeUInt16LE(size, 12); tga.writeUInt16LE(size, 14); tga[16] = 24;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const band = y > 12 && y < 23, edge = y < 4 || y > 59;
    const jewel = band && (x % 16 < 4);
    const color = jewel ? [85, 225, 235] : edge ? [255, 236, 153] : band ? [176, 105, 49] : [242, 183, 72];
    const i = 18 + 3 * (y * size + x);
    tga[i] = color[2]; tga[i+1] = color[1]; tga[i+2] = color[0];
  }
  await writeFile(join(temp, 'enamel.tga'), tga);
  execFileSync(binary, ['-ktx2', '-uastc', '-mipmap', '-file', 'enamel.tga', '-output_file', 'enamel.ktx2'], {cwd: temp});
  const doc = new Document(), buffer = doc.createBuffer();
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  doc.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ encodeSpeed: 5, decodeSpeed: 5 });
  const texture = doc.createTexture('gold enamel').setMimeType('image/ktx2').setImage(await readFile(join(temp, 'enamel.ktx2')));
  const material = doc.createMaterial('gilded enamel').setBaseColorTexture(texture).setMetallicFactor(0.58).setRoughnessFactor(0.29);
  const positions = [], normals = [], uv = [], indices = [];
  const segments = 24;
  // A closed wall with an inner lining. The lower rim follows the sphere at y=.40, radius=.30.
  const point = (i, row) => {
    const angle = i / segments * Math.PI * 2, peak = i % 4 === 0;
    const radius = [0.297, 0.323, peak ? 0.34 : 0.317, peak ? 0.309 : 0.289, 0.267][row];
    const y = [0.401, 0.49, peak ? 0.703 : 0.518, peak ? 0.703 : 0.518, 0.422][row];
    return [radius*Math.cos(angle), y, radius*Math.sin(angle)];
  };
  for (let i = 0; i < segments; i++) for (let row = 0; row < 5; row++) {
    const next = (row+1)%5;
    const a = point(i,row), b = point(i+1,row), c = point(i,next), d = point(i+1,next);
    const u = c.map((v,j)=>v-a[j]), v = b.map((n,j)=>n-a[j]);
    const n = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const length = Math.hypot(...n), base = positions.length/3;
    for (const position of [a,b,c,d]) { positions.push(...position); normals.push(...n.map(t=>t/length)); }
    const level = [0, 0.40, 1, 1, 0.08];
    uv.push(i/segments,level[row], (i+1)/segments,level[row], i/segments,level[next], (i+1)/segments,level[next]);
    indices.push(base,base+2,base+1,base+1,base+2,base+3);
  }
  const accessor = (type, data) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(data);
  const prim = doc.createPrimitive().setMaterial(material).setIndices(accessor(Accessor.Type.SCALAR,new Uint16Array(indices)))
    .setAttribute('POSITION',accessor(Accessor.Type.VEC3,new Float32Array(positions)))
    .setAttribute('NORMAL',accessor(Accessor.Type.VEC3,new Float32Array(normals)))
    .setAttribute('TEXCOORD_0',accessor(Accessor.Type.VEC2,new Float32Array(uv)));
  doc.createScene('crown').addChild(doc.createNode('facet crown').setMesh(doc.createMesh('facet crown').addPrimitive(prim)));
  const io = new NodeIO().registerExtensions([KHRDracoMeshCompression,KHRTextureBasisu])
    .registerDependencies({'draco3d.encoder':await draco.createEncoderModule()});
  const out = fileURLToPath(new URL('../public/models/', import.meta.url));
  await mkdir(out,{recursive:true});
  await io.write(join(out,'facet-crown.glb'),doc);
  process.stdout.write('facet-crown.glb • '+indices.length/3+' triangles\n');
} finally { await rm(temp,{recursive:true,force:true}); }

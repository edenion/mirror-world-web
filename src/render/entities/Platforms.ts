import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Track } from '@core/chart/Track';
import { SPIKE_HEIGHT, SPIKE_RADIUS, TILE_WIDTH } from '@core/physics/Flight';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import { MIRROR_Y, surface, trackZ } from './Space';

const WINDOW = 36;
const DECK_DEPTH = 2.1;

/** An eight-sided slab with cut corners and a bevel on both faces. Top is exactly y=0. */
function slab(name: string, scene: Scene, seam = false): Mesh {
  const x = TILE_WIDTH / 2, z = DECK_DEPTH / 2, cut = 0.23;
  const outline = [[-x+cut,-z],[x-cut,-z],[x,-z+cut],[x,z-cut],[x-cut,z],[-x+cut,z],[-x,z-cut],[-x,-z+cut]];
  const positions: number[] = [], indices: number[] = [], normals: number[] = [];
  const colors: number[] = [], uvs: number[] = [];
  const profile = seam ? [[0.94,-1,0.62],[1,-0.80,0.72],[1,-0.76,0.22],[1,-0.60,0.22],[1,-0.55,0.8],[1,-0.18,0.94],[0.95,0,1]] :
    [[0.94,-1,1],[1,-0.80,1],[1,-0.17,1],[0.95,0,1]];
  for (const [scale, y, shade] of profile) {
    for (const point of outline) {
      positions.push(point[0]*scale, y, point[1]*scale);
      colors.push(shade, shade, shade, 1);
      uvs.push(0.5+point[0]/TILE_WIDTH, 0.5+point[1]/DECK_DEPTH);
    }
  }
  const top = (profile.length-1)*8;
  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;
    for (let row = 0; row < profile.length-1; row++) {
      const a = row*8 + i, b = row*8 + next;
      indices.push(a,b,b+8, a,b+8,a+8);
    }
    if (i > 0 && i < 7) indices.push(0,i+1,i, top,top+i,top+i+1);
  }
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.colors = colors;
  data.uvs = uvs;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.convertToFlatShadedMesh();
  return mesh;
}

/** A machined landing mark, inset perimeter and index ticks, baked once for the entire track. */
function deckInlay(scene: Scene): RawTexture {
  const n = 128, pixels = new Uint8Array(n*n*4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = Math.abs((i+0.5)/n-0.5), z = Math.abs((j+0.5)/n-0.5);
      const rim = Math.max(x, z, (x+z+0.075)*0.55);
      const r = Math.hypot(x, z*DECK_DEPTH/TILE_WIDTH);
      const reticle = Math.abs(r-0.131) < 0.006 && Math.min(x,z) > 0.013;
      const ticks = x > 0.31 && x < 0.39 && z < 0.061 && Math.cos(z*250) > 0.63;
      const engraved = reticle || ticks || Math.abs(rim-0.435) < 0.005;
      const value = engraved ? 174 : r < 0.024 ? 210 : 250;
      const k = (j*n+i)*4;
      pixels[k] = value;
      pixels[k+1] = Math.min(255, value+3);
      pixels[k+2] = Math.min(255, value+5);
      pixels[k+3] = 255;
    }
  }
  return RawTexture.CreateRGBATexture(pixels, n, n, scene, true);
}

class Batch {
  private readonly matrices = new Float32Array(WINDOW * 16);
  private readonly mirror?: Mesh;
  public count = 0;

  constructor(private readonly mesh: Mesh, mirrorRoot?: TransformNode, maxInstances = WINDOW) {
    if (mirrorRoot) this.mirror = mesh.clone(mesh.name + ' reflection', mirrorRoot, true);
    for (let i = 0; i < WINDOW; i++) this.matrices[16*i + 15] = 1;
    for (const part of [mesh, this.mirror]) {
      if (!part) continue;
      part.metadata = { instanceBudget: maxInstances };
      part.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
      part.alwaysSelectAsActiveMesh = true;
      part.isPickable = false;
      part.freezeWorldMatrix();
    }
  }

  public add(x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    const k = this.count++ * 16;
    this.matrices[k] = sx;
    this.matrices[k+5] = sy;
    this.matrices[k+10] = sz;
    this.matrices[k+12] = x;
    this.matrices[k+13] = y;
    this.matrices[k+14] = z;
  }

  public upload(): void {
    this.mesh.isVisible = this.count > 0;
    this.mesh.thinInstanceCount = this.count;
    this.mesh.thinInstanceBufferUpdated('matrix');
    if (this.mirror) {
      this.mirror.isVisible = this.mesh.isVisible;
      this.mirror.thinInstanceCount = this.count;
      this.mirror.thinInstanceBufferUpdated('matrix');
    }
  }
}

export class Platforms {
  private readonly deck: Batch;
  private readonly stems: Batch;
  private readonly spikes: Batch;
  private readonly lit: Batch;
  private readonly glow;
  private windowStart = -1;
  private lastHit = -1;

  constructor(scene: Scene, private readonly track: Track, mirrorRoot?: TransformNode) {
    const deck = slab('bevelled ice', scene, true);
    const ice = surface(scene, 'ice ceramic', 0.52, 0.68, 0.76, 0.31, 0.26);
    ice.albedoTexture = deckInlay(scene);
    deck.material = ice;
    const lit = slab('struck edge', scene);
    this.glow = new StandardMaterial('phosphor', scene);
    this.glow.disableLighting = true;
    lit.material = this.glow;
    const stem = CreateCylinder('fluted pylons', { diameterTop: 1.38, diameterBottom: 0.91, height: 1, tessellation: 8 }, scene);
    stem.convertToFlatShadedMesh();
    stem.material = surface(scene, 'smoked chrome', 0.16, 0.31, 0.37, 0.49, 0.29);
    const spike = CreateCylinder('vermilion glass', { diameterTop: 0, diameterBottom: SPIKE_RADIUS*2,
      height: SPIKE_HEIGHT, tessellation: 16 }, scene);
    spike.convertToFlatShadedMesh();
    const ruby = surface(scene, 'ruby', 0.205, 0.003, 0.009, 0.05, 0.52);
    ruby.emissiveColor.set(0.036, 0.001, 0.002);
    ruby.directIntensity = 0.60;
    ruby.specularIntensity = 0.035;
    ruby.environmentIntensity = 0.18;
    spike.material = ruby;
    this.deck = new Batch(deck, mirrorRoot);
    this.stems = new Batch(stem, mirrorRoot);
    this.spikes = new Batch(spike, mirrorRoot);
    this.lit = new Batch(lit, mirrorRoot, 1);
    this.lit.upload();
    this.update(0, -1, 0);
  }

  public update(beat: number, hit: number, theme: number): void {
    const start = Math.max(0, Math.floor(beat / 8) * 8 - 10);
    if (start !== this.windowStart) {
      this.windowStart = start;
      this.deck.count = this.stems.count = this.spikes.count = 0;
      const end = Math.min(start + WINDOW, this.track.tiles.length);
      for (let i = start; i < end; i++) {
        const tile = this.track.tiles[i];
        if (tile.type === 'gap') continue;
        const x = i * TILE_SPACING, z = trackZ(x), y = tile.elevation * ELEVATION_STEP;
        this.deck.add(x, y, z, 1, 0.33, 1);
        const height = y - 0.31 - MIRROR_Y;
        this.stems.add(x, MIRROR_Y + height/2, z, 1, height, 1);
        if (tile.type === 'spike') this.spikes.add(x, y + SPIKE_HEIGHT/2, z, 1, 1, 1);
      }
      this.deck.upload();
      this.stems.upload();
      this.spikes.upload();
    }
    const pulse = hit < 0 ? 0 : Math.max(0, 1 - (beat - hit) / 0.88);
    const visibleHit = pulse > 0 ? hit : -1;
    if (visibleHit !== this.lastHit) {
      this.lastHit = visibleHit;
      this.lit.count = 0;
      if (visibleHit >= 0) {
        const x = hit*TILE_SPACING, y = this.track.tiles[hit].elevation*ELEVATION_STEP;
        this.lit.add(x, y - 0.19, trackZ(x), 1.022, 0.092, 1.022);
      }
      this.lit.upload();
    }
    this.glow.emissiveColor.set((0.5+theme)*pulse, (3.4-theme)*pulse, 4*pulse);
  }
}

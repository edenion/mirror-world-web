import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { InstanceBatch } from './InstanceBatch';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Track } from '@core/chart/Track';
import { SPIKE_HEIGHT, SPIKE_RADIUS, TILE_WIDTH } from '@core/physics/Flight';
import { spikeUp, spikeWarning, surfaceY } from '@core/physics/Mechanisms';
import { ELEVATION_STEP, TILE_SPACING } from '@core/physics/Kinematics';
import { MIRROR_Y, setEmission, surface, trackHeading, trackX, trackZ } from './Space';

const WINDOW = 36;
const DECK_DEPTH = 2.1;
const SHARDS = 4;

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
function deckInlay(scene: Scene, emissive = false): RawTexture {
  const n = 128, pixels = new Uint8Array(n*n*4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = Math.abs((i+0.5)/n-0.5), z = Math.abs((j+0.5)/n-0.5);
      const rim = Math.max(x, z, (x+z+0.075)*0.55);
      const r = Math.hypot(x, z*DECK_DEPTH/TILE_WIDTH);
      const reticle = Math.abs(r-0.131) < 0.006 && Math.min(x,z) > 0.013;
      const ticks = x > 0.31 && x < 0.39 && z < 0.061 && Math.cos(z*250) > 0.63;
      const engraved = reticle || ticks || Math.abs(rim-0.435) < 0.005;
      const value = emissive ? (engraved ? 225 : r < 0.02 ? 135 : 0) : (engraved ? 130 : 234);
      const k = (j*n+i)*4;
      pixels[k] = value;
      pixels[k+1] = Math.min(255, value+3);
      pixels[k+2] = Math.min(255, value+5);
      pixels[k+3] = 255;
    }
  }
  return RawTexture.CreateRGBATexture(pixels, n, n, scene, true);
}


/** Two chevrons point along the lane. The copper spring collars use the same material. */
function springMark(scene: Scene): Mesh {
  const mesh = new Mesh('spring chevrons',scene);
  const data = new VertexData(), positions: number[] = [], indices: number[] = [];
  for (const x of [-0.25,0.12]) {
    const first = positions.length/3;
    positions.push(x,0,-0.43, x+0.14,0,-0.43, x+0.40,0,0, x+0.14,0,0.43, x,0,0.43, x+0.26,0,0);
    indices.push(first,first+1,first+2, first,first+2,first+5, first+5,first+2,first+3,first+5,first+3,first+4);
  }
  // A flat helical ribbon around the pylon. The lower turn stays anchored as the deck compresses.
  const coilStart = positions.length / 3;
  for (let i = 0; i <= 32; i++) {
    const a = i * Math.PI / 8, x = 0.72*Math.cos(a), z = 0.72*Math.sin(a);
    const y = -0.86 + 0.50*i/32;
    positions.push(x,y,z,x,y+0.045,z);
    if (i > 0) {
      const j = coilStart + 2*i;
      indices.push(j-2,j-1,j, j,j-1,j+1);
    }
  }
  data.positions = positions; data.indices = indices;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions,indices,normals);
  data.normals = normals;
  data.applyToMesh(mesh);
  return mesh;
}

export class Platforms {
  private readonly deck: InstanceBatch;
  private readonly stems: InstanceBatch;
  private readonly spikes: InstanceBatch;
  private readonly lit: InstanceBatch;
  private readonly springs: InstanceBatch;
  private readonly glow: StandardMaterial;
  private readonly ice;
  private readonly deckSlots = new Int16Array(WINDOW);
  private readonly springSlots = new Int16Array(WINDOW);
  private windowStart = -1;
  private dynamicWindow = false;
  private lastDip = 0;
  private lastLanding = -1;
  private lastHit = -1;
  dip = 0;

  constructor(scene: Scene, private readonly track: Track, mirrorRoot?: TransformNode) {
    const symmetry = !!mirrorRoot;
    const deck = slab('bevelled glass',scene,true);
    this.ice = surface(scene,'petrol ceramic',0.16,0.42,0.48,0.34,0.26);
    this.ice.albedoTexture = deckInlay(scene);
    this.ice.emissiveTexture = deckInlay(scene,true);
    deck.material = this.ice;
    const lit = slab('struck edge',scene);
    this.glow = new StandardMaterial('phosphor',scene);
    this.glow.disableLighting = true;
    lit.material = this.glow;
    const stem = CreateCylinder('fluted pylons',{diameterTop:1.34,diameterBottom:0.78,height:1,tessellation:8},scene);
    stem.convertToFlatShadedMesh();
    stem.material = surface(scene,'smoked chrome',0.07,0.19,0.25,0.58,0.26);
    const spike = CreateCylinder('vermilion glass',{diameterTop:0,diameterBottom:SPIKE_RADIUS*2,height:SPIKE_HEIGHT,tessellation:10},scene);
    spike.convertToFlatShadedMesh();
    const ruby = surface(scene,'neon carmine',0.97,0.034,0.046,0.18,0.25);
    ruby.emissiveColor.set(0.51,0.012,0.026);
    ruby.specularIntensity = 0.78;
    spike.material = ruby;
    const mark = springMark(scene);
    const amber = new StandardMaterial('amber enamel',scene);
    amber.disableLighting = true;
    amber.backFaceCulling = false;
    amber.emissiveColor.set(1.5,0.74,0.19);
    mark.material = amber;
    // Each fragile deck consists of two separately falling halves in the same draw.
    let fragile = 0, mostFragile = 0;
    for (let i = 0; i < track.tiles.length; i++) {
      if (track.tiles[i].type === 'fragile') fragile++;
      if (i >= WINDOW && track.tiles[i-WINDOW].type === 'fragile') fragile--;
      mostFragile = Math.max(mostFragile,fragile);
    }
    // Debris lives less than a beat; only one departed tile can own this stock at a time.
    this.deck = new InstanceBatch(deck,WINDOW + mostFragile + (mostFragile ? SHARDS : 0),symmetry,true);
    this.deck.enableColors();
    this.stems = new InstanceBatch(stem,WINDOW,symmetry,true);
    this.spikes = new InstanceBatch(spike,WINDOW,symmetry);
    this.springs = new InstanceBatch(mark,WINDOW,symmetry,true);
    this.lit = new InstanceBatch(lit,1,symmetry);
    this.update(0,-1,0);
  }

  update(beat: number, hit: number, theme: number, land = -1, warning = 0, perfect = -1, inner = 0,
    broken?: ArrayLike<number>, poseBeat = beat): void {
    const start = Math.max(0,Math.floor(beat/8)*8-10);
    const landedType = this.track.tiles[land]?.type;
    const spring = landedType === 'spring';
    const age = (beat-land)/(spring ? 0.76 : 0.49);
    let dip = 0;
    if (land >= 0 && age >= 0 && age < 1 && landedType !== 'elevator' && landedType !== 'fragile' && landedType !== 'pulse_spike') {
      dip = spring ? -0.43*Math.sin(2*Math.PI*age)*Math.exp(-2.8*age)*(1-age)
        : -0.15*Math.sin(age*Math.PI)*(1-age)**2;
    }
    this.dip = dip;
    const moved = dip !== this.lastDip || land !== this.lastLanding;
    const newWindow = start !== this.windowStart;
    if (newWindow) {
      this.windowStart = start;
      this.dynamicWindow = false;
      for (let i = start; i < Math.min(start+WINDOW,this.track.tiles.length); i++) {
        const type = this.track.tiles[i].type;
        if (type === 'pulse_spike' || type === 'elevator' || type === 'fragile') { this.dynamicWindow = true; break; }
      }
    }
    if (newWindow || this.dynamicWindow) this.layout(beat,poseBeat,land,dip,broken);
    else {
      if (land !== this.lastLanding && this.lastDip !== 0) this.recoil(this.lastLanding,0);
      if (moved && (dip !== 0 || this.lastDip !== 0)) this.recoil(land,dip);
    }
    this.lastDip = dip;
    this.lastLanding = land;
    const pulse = hit < 0 ? 0 : Math.max(0,1-(beat-hit)/0.94);
    const visibleHit = pulse > 0 && !broken?.[hit] ? hit : -1;
    if (visibleHit !== this.lastHit || (visibleHit >= 0 && (moved || this.dynamicWindow))) {
      this.lastHit = visibleHit;
      this.lit.count = 0;
      if (visibleHit >= 0) {
        const x = hit*TILE_SPACING, y = surfaceY(this.track.tiles[hit],poseBeat);
        this.lit.add(trackX(x),y-0.16+(land === hit ? dip : 0),trackZ(x),1.034,0.13,1.034,trackHeading(x));
      }
      this.lit.upload();
    }
    const gain = (hit === perfect ? 1.5 : 0.75)*pulse;
    setEmission(this.glow,(0.46+theme)*gain,3.7*gain,4.3*gain);
    setEmission(this.ice,0.06+theme*0.33+warning*1.6+inner*1.25,0.67-theme*0.44-warning*0.15+inner*0.13,
      0.76+theme*0.27-warning*0.48+inner*0.33);
  }

  private layout(effectBeat: number, beat: number, land: number, dip: number, broken?: ArrayLike<number>): void {
    const start = this.windowStart;
    this.deckSlots.fill(-1);
    this.springSlots.fill(-1);
    this.deck.count = this.stems.count = this.spikes.count = this.springs.count = 0;
    for (let i = start; i < Math.min(start+WINDOW,this.track.tiles.length); i++) {
      const tile = this.track.tiles[i];
      if (tile.type === 'gap') continue;
      const d = i*TILE_SPACING, x = trackX(d), z = trackZ(d), heading = trackHeading(d);
      const y = surfaceY(tile,beat) + (i === land ? dip : 0);
      this.deckSlots[i-start] = this.deck.count;
      if (tile.type === 'fragile') {
        const age = broken?.[i] ? Math.max(0,effectBeat-i) : 0;
        if (age > 0.92) continue;
        this.fracture(x,y,z,heading,age);
        if (age > 0) continue;
      } else {
        this.deck.addTinted(x,y,z,1,0.39,1,1,1,1,false,heading);
      }
      const height = y-0.36-MIRROR_Y;
      this.stems.add(x,MIRROR_Y+height/2,z,1,height,1,heading);
      if (tile.type === 'spike' || tile.type === 'pulse_spike') {
        const tremor = tile.type === 'pulse_spike' ? spikeWarning(tile,beat)*Math.sin(beat*75) : 0;
        const extension = spikeUp(tile,beat) ? 1 : 0.04 + 0.025*tremor;
        this.spikes.add(x,y+SPIKE_HEIGHT*extension/2,z,1,extension,1,heading);
      }
      if (tile.type === 'spring') {
        this.springSlots[i-start] = this.springs.count;
        this.springs.add(x,y+0.012,z,1,1+(i === land ? dip/0.86 : 0),1,heading);
      }
    }
    this.deck.upload(); this.stems.upload(); this.spikes.upload(); this.springs.upload();
  }

  private fracture(x: number, y: number, z: number, heading: number, age: number): void {
    const c = Math.cos(heading), s = Math.sin(heading);
    for (let bank = -1; bank <= 1; bank += 2) {
      const offset = bank*(0.54+0.45*age);
      const along = bank*0.17*age;
      const top = y - age*age*(3.5+0.5*bank);
      if (top <= MIRROR_Y) continue;
      const shrink = Math.min(1,(top-MIRROR_Y)/0.39,(0.92-age)/0.24);
      this.deck.addTinted(x+along*c-offset*s,top,z+along*s+offset*c,shrink,0.39*shrink,0.48*shrink,
        1.9,0.73,1.65,false,heading+bank*0.8*age);
    }
    if (age <= 0 || age >= 0.7) return;
    for (let j = 0; j < SHARDS; j++) {
      const angle = heading + (j+0.5)*Math.PI/2;
      const spread = 0.24 + (1.5+0.18*j)*age;
      const top = y + 0.06 + (1.8+0.22*j)*age - 5.4*age*age;
      if (top <= MIRROR_Y) continue;
      const size = (0.15+0.015*j)*(1-age/0.7);
      this.deck.addTinted(x+spread*Math.cos(angle),top,z+spread*Math.sin(angle),size,0.86*size,0.58*size,
        2.1,1.25,2,false,angle+3*age);
    }
  }

  private recoil(tile: number, dip: number): void {
    const i = tile - this.windowStart;
    if (i < 0 || i >= WINDOW) return;
    const slot = this.deckSlots[i];
    if (slot < 0) return;
    const y = this.track.tiles[tile].elevation*ELEVATION_STEP + dip;
    const height = y-0.36-MIRROR_Y;
    this.deck.moveY(slot,y,0.39);
    this.stems.moveY(slot,MIRROR_Y+height/2,height);
    if (this.springSlots[i] >= 0) this.springs.moveY(this.springSlots[i],y+0.012,1+dip/0.86);
  }
}

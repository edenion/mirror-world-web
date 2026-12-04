import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector4, type Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { ChartEventData } from '@schema/chart.schema';
import { TILE_SPACING } from '@core/physics/Kinematics';
import { MIRROR_Y, trackX, trackZ } from '../entities/Space';
import wgsl from '../shaders/mirrorFloor.wgsl?raw';
import glsl from '../shaders/mirrorFloor.frag?raw';

const wgslVertex = `
attribute position: vec3f;
uniform world: mat4x4f;
uniform viewProjection: mat4x4f;
uniform reflectedVP: mat4x4f;
varying surfaceXZ: vec2f;
varying reflectedClip: vec4f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let p = uniforms.world * vec4f(input.position, 1.0);
  vertexOutputs.surfaceXZ = p.xz;
  vertexOutputs.reflectedClip = uniforms.reflectedVP * p;
  vertexOutputs.position = uniforms.viewProjection * p;
}`;
const glslVertex = `
attribute vec3 position;
uniform mat4 world, viewProjection;
varying vec2 surfaceXZ;
void main() {
  vec4 p = world * vec4(position,1.0);
  surfaceXZ = p.xz;
  gl_Position = viewProjection * p;
}`;

export class MirrorFloor {
  readonly material: ShaderMaterial;
  readonly mesh;
  private readonly pulse = Vector4.Zero();
  private readonly tone = Vector4.Zero();

  constructor(scene: Scene, planar: boolean, matrix: Matrix) {
    const gpu = scene.getEngine().isWebGPU;
    this.material = new ShaderMaterial('ruled mirror glass', scene,
      { vertexSource: gpu ? wgslVertex : glslVertex, fragmentSource: gpu ? wgsl : glsl }, {
        shaderLanguage: gpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
        attributes: ['position'], uniforms: ['world', 'viewProjection', 'reflectedVP', 'pulse', 'tone', 'inner'],
        samplers: planar ? ['reflection'] : [], defines: planar ? ['#define PLANAR'] : [],
        needAlphaBlending: !planar,
      });
    this.material.setMatrix('reflectedVP', matrix);
    this.material.setVector4('pulse', this.pulse);
    this.material.setVector4('tone', this.tone);
    this.material.setFloat('inner', 0);
    this.mesh = CreateGround('mirror plane', { width: 300, height: 300 }, scene);
    this.mesh.position.y = MIRROR_Y;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
  }

  public update(beat: number, theme: number, event: ChartEventData | undefined, perfect: number, portal: number, inner: number): void {
    let start = perfect, duration = 1, strength = 1;
    if (event && event.beat >= start) {
      start = event.beat;
      duration = event.durationBeats;
      if (typeof event.params.strength === 'number') strength = Math.min(2, Math.max(0, event.params.strength));
    }
    if (portal >= 0 && portal >= start) {
      start = portal;
      duration = 1.6;
      strength = 1.8;
    }
    const f = duration > 0 ? (beat - start) / duration : 1;
    const x = start*TILE_SPACING;
    this.pulse.set(trackX(x), trackZ(x), f, start < 0 ? 0 : strength * Math.max(0, 1-f));
    this.material.setFloat('inner',inner);
    this.tone.set(0.018+theme*0.055+inner*0.11,0.045-theme*0.018-inner*0.015,0.087+theme*0.065,beat);
    this.mesh.position.x = trackX(Math.floor(beat/16) * 16*TILE_SPACING);
  }
}

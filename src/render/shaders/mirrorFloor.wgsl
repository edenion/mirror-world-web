// M3 阶段：镜世界地面涟漪与反射 WGSL 着色器占位模板
struct Uniforms {
  time: f32,
  beatPhase: f32,
  rippleStrength: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

@fragment
fn main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let pulse = 0.08 + 0.06 * sin(u.beatPhase * 6.2831853);
  return vec4<f32>(0.05 + pulse, 0.08 + pulse, 0.14 + pulse, 1.0);
}

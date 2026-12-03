varying surfaceXZ: vec2f;
varying reflectedClip: vec4f;
uniform pulse: vec4f;
uniform tone: vec4f;
#ifdef PLANAR
var reflectionSampler: sampler;
var reflection: texture_2d<f32>;
#endif

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let p = input.surfaceXZ;
  let delta = p - uniforms.pulse.xy;
  let radius = length(delta);
  let front = radius - uniforms.pulse.z * 6.0;
  let envelope = exp(-front * front * 1.55) * uniforms.pulse.w;
  let slope = delta / max(0.1, radius) * cos(front * 7.5) * envelope;
  let normal = normalize(vec3f(-0.10*slope.x, 1.0, -0.10*slope.y));

  // Fine ruled glass and a wide softbox reflected in the polished surface.
  let uv = p * 0.25;
  let cell = abs(fract(uv + 0.5) - 0.5) / max(fwidth(uv), vec2f(0.0001));
  let rule = 1.0 - smoothstep(0.2, 1.1, min(cell.x, cell.y));
  let strip = 0.5 + 0.5*cos(p.y*0.30 + sin(p.x*0.13)*0.75);
  let glass = uniforms.tone.rgb + 0.055*strip - 0.024*rule
      + vec3f(0.10,0.14,0.15)*envelope*(0.5 + 0.5*sin(front*7.5));
  let attenuation = 0.44 / (1.0 + abs(p.y)*0.034);
#ifdef PLANAR
  let projection = input.reflectedClip.xy / input.reflectedClip.w * 0.5 + 0.5;
  let offset = normal.xz * 0.031 + vec2f(sin(p.y*2.2 + uniforms.tone.w*0.6), 0.0)*0.00045;
  let echo = textureSample(reflection, reflectionSampler, clamp(projection + offset, vec2f(0.001), vec2f(0.999)));
  fragmentOutputs.color = vec4f(mix(glass, echo.rgb, attenuation*echo.a), 1.0);
#else
  fragmentOutputs.color = vec4f(glass, 1.0-attenuation);
#endif
}

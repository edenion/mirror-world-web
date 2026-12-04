varying surfaceXZ: vec2f;
varying reflectedClip: vec4f;
uniform pulse: vec4f;
uniform tone: vec4f;
uniform inner: f32;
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

  let uv = p * 0.25;
  let cell = abs(fract(uv + 0.5) - 0.5) / max(fwidth(uv), vec2f(0.0001));
  let rule = 1.0 - smoothstep(0.2, 1.1, min(cell.x, cell.y));
  let lane = 2.45*sin(p.x*0.17)+0.52*sin(p.x*0.095);
  let bank = abs(p.y-lane);
  let trace = exp(-abs(bank-2.25)*17.0);
  let haze = 0.5+0.5*cos(p.y*0.23+sin(p.x*0.12)*1.4);
  let sky = p*0.66;
  let id = floor(sky);
  let random = fract(sin(dot(id,vec2f(37.23,91.42)))*4375.17);
  let fleck = (1.0-smoothstep(0.0,0.036,length(fract(sky)-vec2f(0.16+0.68*random))))
      * smoothstep(0.77,0.96,random) * smoothstep(1.3,4.0,bank);
  let curtain = smoothstep(5.0,17.0,bank) * (0.45+0.55*haze);
  let backdrop = vec3f(0.035*haze,0.065*(1.0-haze),0.10)*curtain;
  let grid = mix(vec3f(0.011,0.046,0.067), vec3f(0.48,0.10,0.29), uniforms.inner);
  let rail = mix(vec3f(0.018,0.12,0.15), vec3f(0.95,0.39,0.55), uniforms.inner);
  let glass = uniforms.tone.rgb + backdrop + vec3f(0.012,0.058,0.085)*haze + grid*rule
      + rail*trace + vec3f(0.30,0.56,0.66)*fleck
      + vec3f(0.11,0.65,0.74)*envelope*(0.5+0.5*sin(front*7.5));
  let attenuation = 0.72 / (1.0 + bank*0.09);
#ifdef PLANAR
  let projection = input.reflectedClip.xy / input.reflectedClip.w * 0.5 + 0.5;
  let offset = normal.xz * 0.014 + vec2f(sin(p.y*2.2 + uniforms.tone.w*0.6), 0.0)*0.00045;
  let echo = textureSample(reflection, reflectionSampler, clamp(projection + offset, vec2f(0.001), vec2f(0.999)));
  fragmentOutputs.color = vec4f(mix(glass, echo.rgb, attenuation*echo.a), 1.0);
#else
  fragmentOutputs.color = vec4f(glass, 1.0-attenuation);
#endif
}

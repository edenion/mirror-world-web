precision highp float;
varying vec2 surfaceXZ;
uniform vec4 pulse;
uniform vec4 tone;
uniform float inner;

void main() {
  vec2 p = surfaceXZ;
  float front = length(p-pulse.xy) - pulse.z*6.0;
  float envelope = exp(-front*front*1.55)*pulse.w;
  vec2 uv = p*0.25;
  vec2 cell = abs(fract(uv+0.5)-0.5) / max(fwidth(uv),vec2(0.0001));
  float rule = 1.0-smoothstep(0.2,1.1,min(cell.x,cell.y));
  float lane = 2.45*sin(p.x*0.17)+0.52*sin(p.x*0.095);
  float bank = abs(p.y-lane);
  float trace = exp(-abs(bank-2.25)*17.0);
  float haze = 0.5+0.5*cos(p.y*0.23+sin(p.x*0.12)*1.4);
  vec2 sky = p*0.66;
  vec2 id = floor(sky);
  float random = fract(sin(dot(id,vec2(37.23,91.42)))*4375.17);
  float fleck = (1.0-smoothstep(0.0,0.036,length(fract(sky)-vec2(0.16+0.68*random))))
      * smoothstep(0.77,0.96,random) * smoothstep(1.3,4.0,bank);
  float curtain = smoothstep(5.0,17.0,bank) * (0.45+0.55*haze);
  vec3 backdrop = vec3(0.035*haze,0.065*(1.0-haze),0.10)*curtain;
  vec3 grid = mix(vec3(0.011,0.046,0.067), vec3(0.48,0.10,0.29), inner);
  vec3 rail = mix(vec3(0.018,0.12,0.15), vec3(0.95,0.39,0.55), inner);
  vec3 glass = tone.rgb + backdrop + vec3(0.012,0.058,0.085)*haze + grid*rule
      + rail*trace + vec3(0.30,0.56,0.66)*fleck
      + vec3(0.11,0.65,0.74)*envelope*(0.5+0.5*sin(front*7.5));
  gl_FragColor = vec4(glass, 1.0-0.72/(1.0+bank*0.09));
}

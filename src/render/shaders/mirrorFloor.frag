precision highp float;
varying vec2 surfaceXZ;
uniform vec4 pulse;
uniform vec4 tone;

void main() {
  vec2 p = surfaceXZ;
  float front = length(p-pulse.xy) - pulse.z*6.0;
  float envelope = exp(-front*front*1.55)*pulse.w;
  vec2 uv = p*0.25;
  vec2 cell = abs(fract(uv+0.5)-0.5) / max(fwidth(uv),vec2(0.0001));
  float rule = 1.0-smoothstep(0.2,1.1,min(cell.x,cell.y));
  float strip = 0.5+0.5*cos(p.y*0.30+sin(p.x*0.13)*0.75);
  vec3 glass = tone.rgb + 0.055*strip - 0.024*rule
      + vec3(0.10,0.14,0.15)*envelope*(0.5+0.5*sin(front*7.5));
  gl_FragColor = vec4(glass, 1.0-0.44/(1.0+abs(p.y)*0.034));
}

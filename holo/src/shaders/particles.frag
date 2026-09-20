// particles.frag — ponto redondo com borda suave; cor mistura o tom do estado com ciano (metade das partículas).
uniform vec3  uColorA;
uniform vec3  uColorB;
uniform float uAlpha;
varying float vAlpha;
varying float vMix;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float soft = 1.0 - smoothstep(0.0, 1.0, d);
  vec3 col = mix(uColorA, uColorB, step(0.6, vMix));
  gl_FragColor = vec4(col * 1.4, soft * vAlpha * uAlpha);
  #include <colorspace_fragment>
}

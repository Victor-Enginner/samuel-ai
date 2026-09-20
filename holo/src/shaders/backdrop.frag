// backdrop.frag — fundo: preto profundo com uma névoa magenta/vermelha atrás do busto e um horizonte azulado.
// O brilho respira com a voz (uLevel) — sutil, para o ambiente todo "sentir" a fala.
uniform vec3  uTint;
uniform float uLevel;
uniform float uAlpha;
varying vec2  vUv;
void main() {
  vec2  p = vUv * 2.0 - 1.0;
  float glow    = exp(-dot(p * vec2(0.9, 1.25), p * vec2(0.9, 1.25)) * 2.2);
  float horizon = exp(-pow((p.y + 0.55) * 4.0, 2.0)) * 0.35;
  vec3  col = uTint * glow * (0.11 + uLevel * 0.08) + vec3(0.05, 0.10, 0.35) * horizon * 0.5;
  gl_FragColor = vec4(col * uAlpha, 1.0);
  #include <colorspace_fragment>
}

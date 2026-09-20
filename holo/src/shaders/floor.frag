// ════════════════════════════════════════════════════════════════════════════
// floor.frag — piso cyberpunk: grade neon procedural (sem textura) + poça de luz do projetor + ondas da voz.
//   grade menor ciano, maior magenta, rolando devagar; some com a distância (fade exponencial).
//   `fwidth` mantém a linha com ~1px de espessura em qualquer distância (sem aliasing/moiré no horizonte).
//   ondas: anéis que nascem sob o busto e viajam pelo chão; força = uWave (estado) × uLevel (áudio).
// ════════════════════════════════════════════════════════════════════════════
uniform float uTime;
uniform float uLevel;
uniform float uWave;
uniform vec3  uMajor;
uniform vec3  uMinor;
uniform vec3  uGlow;
varying vec3  vW;

float gridLine(vec2 p, float size) {
  vec2 c = p / size;
  vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
  return 1.0 - min(min(g.x, g.y), 1.0);
}

void main() {
  vec2  p = vW.xz;
  float d = length(p);
  vec2  q = p + vec2(0.0, uTime * 0.12);                     // rolagem lenta em direção à câmera

  float minor = gridLine(q, 0.5);
  float major = gridLine(q, 2.0);
  float fade  = exp(-d * 0.16);

  vec3 col = (uMinor * minor * 0.35 + uMajor * major * 0.9) * fade;

  float r    = fract(uTime * 0.45);
  float wave = exp(-pow((d - r * 9.0) * 1.6, 2.0)) * (1.0 - r) * uWave;
  col += uGlow * wave * (0.6 + uLevel * 1.5);

  col += uGlow * exp(-d * d * 0.9) * (0.25 + uLevel * 0.5);  // poça de luz sob o projetor

  gl_FragColor = vec4(col, clamp(max(max(col.r, col.g), col.b), 0.0, 1.0));
  #include <colorspace_fragment>
}

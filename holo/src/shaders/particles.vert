// ════════════════════════════════════════════════════════════════════════════
// particles.vert — poeira holográfica volumétrica, 100% animada na GPU (CPU só atualiza uniforms).
//   subida lenta em loop + órbita leve            → "poeira de luz" flutuando
//   uConverge (ouvindo)                           → partículas são puxadas para o alvo (rosto/peito)
//   uLevel (áudio)                                → sopra as partículas para fora e as faz crescer
// aSeed: xyz = aleatórios 0..1 (fase/velocidade/atraso), w = tamanho relativo.
// ════════════════════════════════════════════════════════════════════════════
attribute vec4 aSeed;

uniform float uTime;
uniform float uSpeed;
uniform float uConverge;
uniform float uLevel;
uniform float uPixelRatio;
uniform vec3  uTarget;

varying float vAlpha;
varying float vMix;

void main() {
  vec3  p = position;
  float t = uTime * uSpeed;

  // subida em loop vertical (altura total 6)
  p.y = mod(p.y + t * (0.06 + aSeed.x * 0.10) + 3.0, 6.0) - 3.0;

  // órbita leve, fase/velocidade por partícula
  float a = t * (0.15 + aSeed.y * 0.2) + aSeed.z * 6.2831;
  p.x += sin(a) * 0.18 * (0.5 + aSeed.y);
  p.z += cos(a * 1.1) * 0.18 * (0.5 + aSeed.x);

  // convergência: cada partícula "atrasa" um pouco (aSeed.z) → forma um funil, não um ponto instantâneo
  float c = uConverge * smoothstep(0.0, 1.0, aSeed.z * 0.6 + 0.4);
  p += (uTarget - p) * c * 0.6;

  // pulso do áudio: empurra para fora do alvo
  p += normalize(p - uTarget + vec3(1e-4)) * uLevel * 0.35 * aSeed.x;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (aSeed.w * 3.2 + 1.4) * (1.0 + uLevel * 0.8) * uPixelRatio * 2.6 / -mv.z;
  gl_Position = projectionMatrix * mv;

  vAlpha = (0.25 + 0.75 * fract(aSeed.x * 7.0 + t * 0.4)) * smoothstep(3.0, 2.2, abs(p.y));
  vMix = aSeed.y;
}

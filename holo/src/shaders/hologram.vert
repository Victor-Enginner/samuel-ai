// ════════════════════════════════════════════════════════════════════════════
// hologram.vert — vértice do busto holográfico do Samuel
//
// Faz 3 coisas ANTES de o fragment shader pintar:
//   1. respiração  → o torso "infla" levemente (mais no peito, menos na cabeça)
//   2. mandíbula   → a metade inferior do rosto desce conforme a voz (uMouth)
//   3. glitch      → fatias horizontais do modelo saltam de lado (instabilidade de projeção)
// Tudo em GPU: 0 custo de CPU por vértice.
// ════════════════════════════════════════════════════════════════════════════

uniform float uTime;
uniform float uBreath;   // 0..1  amplitude da respiração (depende do estado)
uniform float uMouth;    // 0..1  abertura da boca ← amplitude do áudio do TTS
uniform float uGlitch;   // 0..1  intensidade do glitch

// 0 = cabeça, 1 = pescoço, 2 = tronco  (atributo gerado em buildBust.ts)
attribute float aPart;

varying vec3  vPos;      // posição em espaço do OBJETO: scanlines/contornos "grudam" no modelo
varying vec3  vNormalV;  // normal em view-space (fresnel)
varying vec3  vViewDir;  // direção até a câmera (view-space)
varying float vPart;

// hash barato e determinístico (sem textura)
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vec3 p = position;
  vPart = aPart;

  // 1) RESPIRAÇÃO ─ ciclo lento (~5,5 s). Tronco 100%, pescoço 40%, cabeça 15%.
  float breath = sin(uTime * 1.15) * 0.5 + 0.5;
  float gain   = aPart > 1.5 ? 1.0 : (aPart > 0.5 ? 0.4 : 0.15);
  p += normal * breath * uBreath * 0.03 * gain;

  // 2) MANDÍBULA ─ só a parte frontal da cabeça, abaixo da linha da boca (y ≈ -0.5 no espaço da cabeça).
  //    `1 - smoothstep(a,b,y)` (a<b) vale 1 embaixo e 0 em cima; smoothstep com a>b é indefinido em GLSL.
  float frontal = smoothstep(0.0, 0.5, normal.z);
  float isHead  = 1.0 - step(0.5, aPart);
  float jaw     = isHead * (1.0 - smoothstep(-0.72, -0.50, p.y)) * frontal;
  p.y -= jaw * uMouth * 0.11;
  p.z -= jaw * uMouth * 0.02;

  // 3) GLITCH ─ o corpo é fatiado em faixas de ~1/16 de altura; a cada 1/14 s sorteamos quais saltam em X.
  float slice = floor(p.y * 16.0 + floor(uTime * 14.0) * 7.31);
  float on    = step(1.0 - 0.22 * uGlitch, hash11(slice));
  p.x += (hash11(slice + 3.7) - 0.5) * 0.5 * uGlitch * on;

  vPos = p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}

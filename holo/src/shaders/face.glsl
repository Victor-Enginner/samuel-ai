// ════════════════════════════════════════════════════════════════════════════
// face.glsl — ROSTO-TELA de LEDs, injetado no EMISSIVO do material da viseira (MeshPhysicalMaterial).
//
// Por que dentro do material PBR e não num quad por cima? Assim a viseira continua sendo vidro preto REAL
// (reflexos do ambiente, clearcoat) e o rosto é só luz somada por cima — exatamente como uma tela por trás
// de um vidro. Cor emissiva > 1 ⇒ o Bloom faz os LEDs "vazarem" luz.
//
// Como funciona:
//   1. p = coordenadas de tela em metros (origem no centro da viseira).
//   2. Quantiza p numa grade de LEDs (célula uCell) e avalia as formas no CENTRO da célula → visual pixelado.
//   3. Formas = SDFs: olhos (retângulo arredondado → crescente "^" por mistura), boca (curva, elipse D,
//      equalizador de 16 barras, 3 pontos), + efeitos (varredura, retículo, faíscas arco-íris).
//   4. Cada LED = disco suave dentro da célula (máscara `dotm`) → aparência de matriz de LEDs.
// ════════════════════════════════════════════════════════════════════════════

uniform float uFaceT;
uniform vec3  uFaceColor;
uniform float uFaceGain;
uniform vec2  uFaceScale;   // tamanho físico do patch da viseira (m)
uniform float uCell;        // passo do LED (m)
uniform vec4  uEyeA;        // halfW, halfH, roundness, tilt
uniform vec4  uEyeB;        // arc, gazeX, gazeY, sep
uniform vec4  uMouthA;      // halfW, openH, curve, thickness
uniform vec4  uMouthB;      // bars, flatTop, dots, shakeY
uniform vec4  uFx;          // scan, sparkle, reticle, rainbow
uniform float uBlinkF;
uniform float uBars[16];
varying vec2  vFaceUv;

float sdRBox(vec2 p, vec2 b, float r) {
  r = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

// olho: side = -1 esquerdo, +1 direito. Espaço local com o canto INTERNO sempre em -x (espelhado).
float eyeD(vec2 p, float side) {
  vec2 c = vec2(side * uEyeB.w, 0.13) + vec2(uEyeB.y, uEyeB.z) * 0.03;
  vec2 q = p - c;
  q.x *= side;
  float ct = cos(uEyeA.w), st = sin(uEyeA.w);
  q = vec2(ct * q.x + st * q.y, -st * q.x + ct * q.y);       // tilt: >0 baixa o canto interno (zangado)

  float w = uEyeA.x;
  float h = max(uEyeA.y * uBlinkF, 0.004);
  float dBox = sdRBox(q, vec2(w, h), uEyeA.z * min(w, h));

  // feliz "^": faixa de anel (crescente); arc<0 espelha (∪)
  float k = abs(uEyeB.x);
  vec2 qa = q;
  if (uEyeB.x < 0.0) qa.y = -qa.y;
  float R = w * 1.1;
  vec2 cc = vec2(0.0, 0.6 * h - R);
  float dArc = max(abs(length(qa - cc) - R) - h * 0.34, abs(qa.x) - w);
  dArc = max(dArc, -(qa.y + h * 0.45));                        // só a metade de CIMA do anel → "^" (sem isso vira um anel fechado)
  return mix(dBox, dArc, k);
}

// intensidade de LED (0..1) a partir de uma distância assinada avaliada no centro da célula
float led(float d) { return 1.0 - smoothstep(-uCell * 0.35, uCell * 0.55, d); }

vec3 faceEmission(vec2 uv) {
  vec2 p = (uv - 0.5) * uFaceScale;
  p.y -= uMouthB.w;                                            // tremor vertical (risada/erro)

  // borda da "tela" (retângulo arredondado): fora dela não há LEDs
  float screen = 1.0 - smoothstep(-0.004, 0.004, sdRBox(p - vec2(0.0, -0.02), vec2(0.37, 0.27), 0.06));
  if (screen < 0.001) return vec3(0.0);

  vec2 cellId = floor(p / uCell);
  vec2 pc = (cellId + 0.5) * uCell;                            // centro da célula
  float dotm = 1.0 - smoothstep(0.30, 0.46, length(fract(p / uCell) - 0.5));

  // ── olhos ──
  float eyes = max(led(eyeD(pc, -1.0)), led(eyeD(pc, 1.0)));

  // ── boca ──
  vec2 q = pc - vec2(0.0, -0.17);
  float hw = uMouthA.x;
  float x = clamp(q.x / hw, -1.0, 1.0);
  float yline = uMouthA.z * hw * 0.55 * x * x - uMouthA.z * hw * 0.28;      // sorriso: pontas p/ cima
  float dLine = max(abs(q.x) - hw, abs(q.y - yline) - uMouthA.w);
  float openH = max(uMouthA.y, 0.001);
  float dE = (length(vec2(q.x / hw, q.y / openH)) - 1.0) * min(hw, openH);
  dE = mix(dE, max(dE, q.y), uMouthB.y);                                   // D-shape (risada): topo reto
  float dShape = mix(dLine, dE, smoothstep(0.004, 0.03, uMouthA.y));
  float mouthShape = led(dShape) * step(0.0005, uMouthA.w + uMouthA.y);

  // equalizador: 16 barras simétricas em torno do eixo da boca
  float ix = (q.x + hw) / (2.0 * hw) * 16.0;
  int bi = int(clamp(floor(ix), 0.0, 15.0));
  float bx = (fract(ix) - 0.5) * (2.0 * hw / 16.0);
  float bh = 0.006 + uBars[bi] * 0.075;
  float dBars = max(max(abs(bx) - (hw / 16.0) * 0.6, abs(q.y) - bh), abs(q.x) - hw);
  float mouthBars = led(dBars);

  // três pontos "pulsando em sequência"
  float dots = 0.0;
  for (int i = 0; i < 3; i++) {
    float dd = length(q - vec2((float(i) - 1.0) * 0.055, 0.0)) - 0.017;
    dots = max(dots, led(dd) * (0.3 + 0.7 * max(0.0, sin(uFaceT * 6.0 - float(i) * 1.3))));
  }

  float mouth = max(mix(mouthShape, mouthBars, uMouthB.x), dots * uMouthB.z);

  float I = max(eyes, mouth);

  // ── efeitos ──
  // varredura: linha que sobe/desce a tela toda (acende até LEDs "apagados")
  float scanY = -0.28 + 0.56 * fract(uFaceT * 0.7);
  I += uFx.x * exp(-pow((pc.y - scanY) * 38.0, 2.0)) * 0.85;
  // retículo: anel tracejado girando em volta de cada olho
  for (int s = 0; s < 2; s++) {
    float side = s == 0 ? -1.0 : 1.0;
    vec2 e = pc - vec2(side * uEyeB.w, 0.13);
    float ring = abs(length(e) - 0.13) - 0.004;
    float dash = step(0.5, fract(atan(e.y, e.x) * 2.5 / 3.14159 + uFaceT * 0.3));
    I += uFx.z * led(ring) * dash * 0.8;
  }
  // faíscas: LEDs aleatórios piscando na região dos olhos
  float nearEye = max(1.0 - smoothstep(0.0, 0.05, eyeD(pc, -1.0) - 0.05), 1.0 - smoothstep(0.0, 0.05, eyeD(pc, 1.0) - 0.05));
  I += uFx.y * nearEye * step(0.9, h21(cellId + floor(uFaceT * 10.0)));

  // LEDs "apagados" quase invisíveis: dá textura de matriz sem entregar que é uma tela
  float base = 0.012;
  vec3 col = mix(uFaceColor, hsv(fract(uFaceT * 0.15 + cellId.x * 0.03 + cellId.y * 0.02), 0.65, 1.0), uFx.w);
  return col * (base + I) * dotm * screen * uFaceGain;
}

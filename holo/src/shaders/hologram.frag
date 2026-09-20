// ════════════════════════════════════════════════════════════════════════════
// hologram.frag — pele holográfica do Samuel
//
// Ingredientes (nessa ordem no código):
//   • materialização  : o corpo "se imprime" de baixo p/ cima (uReveal), com linha brilhante na frente
//   • fresnel         : borda brilhante (o que dá cara de projeção de luz, não de plástico)
//   • luz falsa       : um termo Lambert suave só p/ o rosto ter volume legível
//   • contornos/scan  : linhas horizontais no espaço do objeto + micro-scanline + feixe varrendo
//   • aberração fake  : franja ciano de um lado / magenta do outro (pós-processo faz o resto)
//   • luzes emissivas : olhos e núcleo do peito "vazam" luz vermelha na pele ao redor; boca acende com a voz
//   • dissolução      : o busto some na base (é uma projeção, não um corpo)
// Blending ADITIVO: tudo soma luz sobre o fundo escuro → cor > 1 alimenta o Bloom.
// ════════════════════════════════════════════════════════════════════════════

uniform float uTime;
uniform vec3  uTint;         // cor base do estado (magenta-vermelho; ciano ao pensar)
uniform vec3  uRim;          // cor da borda
uniform float uScanSpeed;
uniform float uScanDensity;
uniform float uFlicker;      // 0..~0.4 amplitude do tremor de brilho
uniform float uReveal;       // 0..1 materialização
uniform float uAlpha;        // multiplicador global (reflexo no chão usa < 1)
uniform float uMouth;        // 0..1
uniform float uEye;          // intensidade dos olhos (vaza luz na pele)
uniform float uCore;         // pulso do núcleo (vaza luz no tronco)
uniform vec3  uCorePos;
uniform vec3  uEyeL;
uniform vec3  uEyeR;
uniform float uBottomY;      // y onde o busto dissolve

varying vec3  vPos;
varying vec3  vNormalV;
varying vec3  vViewDir;
varying float vPart;

void main() {
  // ── materialização ────────────────────────────────────────────────────────
  float revealY = mix(uBottomY - 0.3, 1.3, uReveal);
  if (vPos.y > revealY) discard;
  float building = 1.0 - step(0.999, uReveal);               // só enquanto materializa
  float edge = exp(-pow((vPos.y - revealY) * 9.0, 2.0)) * building;

  vec3 N = normalize(vNormalV);
  vec3 V = normalize(vViewDir);

  // ── fresnel + "luz" ───────────────────────────────────────────────────────
  float fres = pow(1.0 - abs(dot(N, V)), 2.4);
  float key  = 0.12 + 0.88 * max(dot(N, normalize(vec3(-0.35, 0.45, 0.82))), 0.0);

  // ── contornos e varredura ─────────────────────────────────────────────────
  // linhas FINAS (smoothstep alto) — bandas grossas achatam o volume e a cara vira uma "casca" rosa.
  float lines = smoothstep(0.78, 1.0, sin(vPos.y * uScanDensity - uTime * uScanSpeed) * 0.5 + 0.5);
  float fine  = 0.85 + 0.15 * sin(vPos.y * 420.0 - uTime * 30.0);      // micro-scanline
  float sweepY = mix(1.3, uBottomY, fract(uTime * 0.18));              // feixe do projetor descendo
  float beam  = exp(-pow((vPos.y - sweepY) * 9.0, 2.0));

  // ── cor ───────────────────────────────────────────────────────────────────
  // franja: ciano (esquerda) ↔ magenta (direita) segundo a normal → aberração barata por fragmento
  vec3 fringe = mix(vec3(0.05, 0.95, 1.0), vec3(1.0, 0.10, 0.75), N.x * 0.5 + 0.5);

  // Interior ESCURO e translúcido; a luz vem das bordas (fresnel), das linhas e do relevo (key).
  vec3 col = uTint * key * (0.10 + 0.34 * lines) * fine;
  col += fringe * fres * 0.95;
  col += uRim   * fres * 0.50;
  col += uTint  * beam * 0.55;

  // luz vermelha dos olhos na pele (só cabeça)
  float isHead = 1.0 - step(0.5, vPart);
  float dl = distance(vPos, uEyeL);
  float dr = distance(vPos, uEyeR);
  col += vec3(1.0, 0.05, 0.08) * uEye * (exp(-dl * dl * 18.0) + exp(-dr * dr * 18.0)) * 0.55 * isHead;

  // boca: fenda vermelha que abre com a voz (só frente da cabeça)
  vec2  md    = vec2(vPos.x / 0.24, (vPos.y + 0.60) / (0.012 + 0.05 * uMouth));
  float mouth = exp(-dot(md, md)) * step(0.0, vPos.z) * isHead;
  col += vec3(1.0, 0.12, 0.30) * mouth * (0.35 + 1.6 * uMouth);

  // luz do núcleo espalhada no tronco/pescoço
  float dc = distance(vPos, uCorePos);
  col += vec3(1.0, 0.25, 0.05) * uCore * exp(-dc * dc * 1.1) * 0.85 * step(0.5, vPart);

  // ── alfa ──────────────────────────────────────────────────────────────────
  float facing = gl_FrontFacing ? 1.0 : 0.35;                          // costas do polígono mais fracas
  float a = (0.07 + 0.10 * key + 0.65 * fres + 0.35 * lines + 0.8 * beam) * facing;
  a *= 1.0 + uFlicker * sin(uTime * 61.0 + vPos.y * 3.0);              // tremor de projeção
  a *= smoothstep(uBottomY, uBottomY + 0.9, vPos.y);                   // dissolve na base
  // pescoço: some antes de entrar no tronco (senão o cilindro aparece por dentro da pele translúcida)
  float isNeck = step(0.5, vPart) * (1.0 - step(1.5, vPart));
  a *= mix(1.0, smoothstep(-1.6, -1.2, vPos.y), isNeck);
  // boca: a fenda também ganha ALFA (senão o brilho é multiplicado por ~0.2 e some)
  a += mouth * (0.25 + 0.75 * uMouth);
  a += edge;
  col += vec3(0.6, 1.0, 1.0) * edge * 1.5;                             // linha de impressão ciano-branca

  gl_FragColor = vec4(col, clamp(a * uAlpha, 0.0, 1.0));
  #include <colorspace_fragment>
}

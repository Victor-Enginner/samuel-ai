// ════════════════════════════════════════════════════════════════════════════
// eye.frag — olho vermelho emissivo (quad com UV 0..1)
//
// Implementação: NÃO é um material "emissive" de PBR. É um quad aditivo com cor > 1.0 no núcleo.
// O EffectComposer aplica Bloom só em pixels acima do luminanceThreshold — então o olho "vaza" luz
// e o resto do holograma (mais escuro) não. Emissive+Bloom = 1 draw call, sem luzes reais.
//
//   forma amendoada : |y| < uOpen * (1-x²)^0.8  → uOpen anima pálpebra (meia-luz no idle, piscada)
//   íris            : gradiente radial vermelho, núcleo quente (laranja-branco)
//   pupila          : buraco escuro de raio uPupil (dilata ouvindo, contrai pensando/erro)
//   uGaze           : desloca íris/pupila → olhar "vivo" (sacadas) e varredura ao pensar
// ════════════════════════════════════════════════════════════════════════════

uniform float uIntensity;
uniform float uOpen;
uniform float uPupil;
uniform vec2  uGaze;
uniform vec3  uColor;

varying vec2 vUv;

void main() {
  vec2 uv = vUv * 2.0 - 1.0;

  // pálpebras (máscara suave)
  float lid    = max(uOpen, 0.001) * pow(max(1.0 - uv.x * uv.x, 0.0), 0.8) * 0.62;
  float inside = 1.0 - smoothstep(lid - 0.05, lid, abs(uv.y));

  // íris e pupila deslocadas pelo olhar
  vec2  g = uv - uGaze * vec2(0.42, 0.12);
  float r = length(g * vec2(0.9, 1.7));
  float iris = smoothstep(0.62, 0.0, r);

  float pr    = 0.06 + 0.26 * uPupil;
  float pupil = 1.0 - smoothstep(pr - 0.03, pr + 0.03, length(g * vec2(1.0, 1.7)));

  vec3 col = uColor * (0.25 + 1.5 * iris);
  col = mix(col, vec3(1.0, 0.72, 0.55), smoothstep(0.30, 0.0, r) * 0.55); // núcleo quente
  col *= 1.0 - pupil * 0.92;
  col += uColor * 0.5 * smoothstep(0.55, 0.75, r) * (1.0 - smoothstep(0.75, 0.9, r)); // limbo (anel)
  col *= uIntensity;

  gl_FragColor = vec4(col, inside * clamp(uIntensity, 0.0, 1.0));
  #include <colorspace_fragment>
}

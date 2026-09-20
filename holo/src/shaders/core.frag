// ════════════════════════════════════════════════════════════════════════════
// core.frag — núcleo de MAGMA pulsante no peito
//
// Magma = ruído fractal (fBm) animado: manchas escuras avermelhadas + "veias" quentes onde o ruído cruza 0.5.
// uPulse (0..~2) é o único botão de controle: vem de visual.core = soma ponderada de
//   batimento (idle) + microfone (ouvindo) + irregularidade (pensando) + WAVEFORM DA VOZ (falando) + strobe (erro).
// Pulso alto → veias viram amarelo-branco e o brilho passa do threshold do Bloom → o peito "explode" de luz.
// ════════════════════════════════════════════════════════════════════════════

uniform float uTime;
uniform float uPulse;

varying vec3 vObj;
varying vec3 vN;
varying vec3 vV;

// ruído de valor 3D + fBm (4 oitavas)
float h31(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(h31(i + vec3(0, 0, 0)), h31(i + vec3(1, 0, 0)), f.x),
        mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x),
        mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 p = vObj * 22.0;   // frequência alta: o raio da esfera é ~0.2, precisa de vários ciclos de ruído
  float speed = 0.35 + uPulse * 0.5;                       // magma corre mais rápido quando pulsa
  float n = fbm(p + vec3(0.0, uTime * speed, uTime * 0.2));

  float vein = pow(1.0 - abs(n * 2.0 - 1.0), 3.0);         // veias onde n ≈ 0.5
  vec3 magma = mix(vec3(0.06, 0.0, 0.0), vec3(1.0, 0.10, 0.02), smoothstep(0.25, 0.75, n));
  magma = mix(magma, vec3(1.0, 0.72, 0.22), vein * clamp(uPulse, 0.0, 1.5));

  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  vec3 col = magma * (0.30 + 1.25 * uPulse) + vec3(1.0, 0.18, 0.10) * fres * (0.5 + 0.9 * uPulse);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}

// ════════════════════════════════════════════════════════════════════════════
// ring.frag — "pulso magnético": anel tracejado girando + ondas que nascem do núcleo e se expandem.
// uPulse (nível do áudio) controla a força; uWave liga/desliga as ondas por estado (falando > ouvindo > ocioso).
// ════════════════════════════════════════════════════════════════════════════
uniform float uTime;
uniform float uPulse;
uniform float uWave;
uniform vec3  uColor;
varying vec2  vUv;

void main() {
  vec2  p   = vUv * 2.0 - 1.0;
  float r   = length(p);
  float ang = atan(p.y, p.x);

  // anel fixo tracejado, girando devagar
  float dash = smoothstep(0.35, 0.55, abs(sin(ang * 9.0 + uTime * 0.6)));
  float base = exp(-pow((r - 0.42) * 22.0, 2.0)) * dash * (0.35 + 0.9 * uPulse);

  // duas ondas defasadas expandindo do centro, esmaecendo ao chegar na borda
  float w1 = fract(uTime * 0.55);
  float w2 = fract(uTime * 0.55 + 0.5);
  float waves = exp(-pow((r - w1) * 10.0, 2.0)) * (1.0 - w1) + exp(-pow((r - w2) * 10.0, 2.0)) * (1.0 - w2);

  float a = (base + waves * uWave * (0.35 + uPulse)) * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(uColor * a * 1.6, a);
  #include <colorspace_fragment>
}

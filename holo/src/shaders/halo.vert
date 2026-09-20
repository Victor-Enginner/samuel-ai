// halo.vert — UM ponto grande (sprite) para o brilho volumétrico do núcleo. Sempre de frente p/ a câmera.
uniform float uSize;
uniform float uPixelRatio;
uniform float uPulse;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * uPixelRatio * (0.75 + 0.55 * uPulse) / -mv.z;
  gl_Position = projectionMatrix * mv;
}

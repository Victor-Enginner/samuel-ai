// halo.frag — gradiente radial suave (queda ^2.2). Aditivo: soma luz vermelha em volta do núcleo.
uniform vec3  uColor;
uniform float uPulse;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float g = pow(1.0 - clamp(d, 0.0, 1.0), 2.2);
  gl_FragColor = vec4(uColor * g * (0.28 + 1.0 * uPulse), g);
  #include <colorspace_fragment>
}

// quad.vert — vértice genérico p/ planos com UV (olhos, anéis de pulso). Sem transformação especial.
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}

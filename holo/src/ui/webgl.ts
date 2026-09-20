/** Detecta WebGL2 sem deixar contexto pendurado (perder contextos é o primeiro sintoma de GPU sobrecarregada). */
export function webgl2Supported(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

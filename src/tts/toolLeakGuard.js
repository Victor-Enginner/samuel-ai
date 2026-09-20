/**
 * toolLeakGuard — impede que a SINTAXE de chamada de ferramenta vaze para a fala e para a tela.
 *
 * Real (log de 2026-09-20): o modelo emitiu a chamada de ferramenta como TEXTO e o TTS leu em voz alta:
 *   [TTS] faber → "tool_call function canaldarkcriarpacotevideo"
 * O texto chega em pedaços (tokens), então o marcador pode vir partido ("<tool" + "_call>"). O guard segura
 * uma pequena cauda (holdback) para enxergar o marcador inteiro; ao detectá-lo, descarta dali em diante.
 * Custo: a fala/texto atrasa no máximo `holdback` caracteres (imperceptível).
 */

const LEAK = /(<\s*\/?\s*tool_call|\btool_call\b|<\s*function\s*=|<\|python_tag\|>|\bfunction_call\b|"tool_calls"\s*:|\{\s*"name"\s*:\s*"[a-z0-9_]+"\s*,\s*"(?:arguments|parameters)"|\{\s*"(?:tool|function|action)"\s*:)/i;

/** Corta o texto no primeiro marcador de chamada de ferramenta (para mensagens já completas). */
export function stripToolLeak(text) {
  const s = String(text ?? '');
  const m = LEAK.exec(s);
  return (m ? s.slice(0, m.index) : s).trimEnd();
}

export function createToolLeakGuard({ holdback = 16 } = {}) {
  let buf = '';
  let leaked = false;
  return {
    /** Recebe um token; devolve o trecho SEGURO para emitir agora ('' = ainda segurando). */
    push(token) {
      if (leaked || !token) return '';
      buf += token;
      const m = LEAK.exec(buf);
      if (m) {
        leaked = true;
        const safe = buf.slice(0, m.index);
        buf = '';
        return safe;
      }
      if (buf.length > holdback) {
        const out = buf.slice(0, buf.length - holdback);
        buf = buf.slice(-holdback);
        return out;
      }
      return '';
    },
    /** Fim do stream: libera a cauda retida (se não houve vazamento). */
    flush() {
      if (leaked) return '';
      const out = buf;
      buf = '';
      return out;
    },
    get leaked() {
      return leaked;
    },
  };
}

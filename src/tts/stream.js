/**
 * SentenceTTSStream — TTS por fronteiras de frase (Salto de latência em voz)
 *
 * Antes: o áudio só era sintetizado DEPOIS que todo o pipeline terminava
 * (generateTTS(result.message)). Para uma resposta de 30s de fala, o usuário
 * esperava a geração completa + síntese completa antes de ouvir a 1ª palavra.
 *
 * Agora: cada token do stream entra aqui; quando um limite de frase é
 * detectado, a frase vai para síntese IMEDIATAMENTE enquanto o modelo segue
 * gerando. O 1º áudio chega ~1 frase após o início do stream.
 *
 * Contrato com o frontend:
 *   - chunks chegam como { type:'audio', data, mime, ttsChunk:true, seq }
 *   - fim da fala: { type:'tts_done' }
 *   - o frontend mantém fila sequencial (não para o chunk anterior).
 */

import { generateTTS } from './index.js';
import { readFileSync, existsSync } from 'fs';

const MIN_SENTENCE_CHARS = 30;   // evita quebrar em "Sr." / "ex." falsos
const MAX_SENTENCE_CHARS = 280;  // frase muito longa: quebra na última pausa
const BOUNDARY_RE = /([.!?…])\s|\n+/;

export function createSentenceTTSStream({ send, voice = null, isCancelled = () => false, synth = null }) {
  let buf        = '';
  let started    = false;  // já emitiu pelo menos 1 chunk?
  let done       = false;
  let aborted    = false;
  let seq        = 0;
  let synthChain = Promise.resolve(); // serializa sínteses mantendo a ordem

  function speak(text) {
    const sentence = text.trim();
    if (!sentence || aborted) return;
    started = true;
    synthChain = synthChain.then(async () => {
      if (aborted || isCancelled()) return;
      try {
        // synth injetável (testes); default: síntese real via generateTTS
        const audioPath = synth
          ? await synth(sentence)
          : await generateTTS(sentence, voice);
        if (aborted || isCancelled()) return;
        if (audioPath && existsSync(audioPath) && send) {
          const mime = audioPath.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
          send(JSON.stringify({
            type: 'audio',
            data: readFileSync(audioPath).toString('base64'),
            mime,
            ttsChunk: true,
            seq: seq++,
          }));
        }
      } catch (err) {
        console.warn('[streamTTS] chunk falhou:', err.message?.slice(0, 80));
      }
    });
  }

  /** Divide o buffer em frases prontas e as enfileira. */
  function flushCompleteSentences(final = false) {
    // Quebra forçada: buffer excedeu o máximo → corta na última pausa razoável
    if (!final) {
      while (buf.length > MAX_SENTENCE_CHARS) {
        const cut = Math.max(
          buf.lastIndexOf(', ', MAX_SENTENCE_CHARS),
          buf.lastIndexOf(' ', MAX_SENTENCE_CHARS),
        );
        if (cut < MIN_SENTENCE_CHARS) break;
        speak(buf.slice(0, cut + 1));
        buf = buf.slice(cut + 1);
      }
    }

    let m;
    while ((m = BOUNDARY_RE.exec(buf)) !== null) {
      const end = m.index + m[0].length;
      const sentence = buf.slice(0, end);
      if (sentence.trim().length >= MIN_SENTENCE_CHARS) {
        speak(sentence);
        buf = buf.slice(end);
      } else {
        // Frase curta demais antes do limite — anexa com a próxima
        const next = BOUNDARY_RE.exec(buf.slice(end));
        if (!next) break;
        const end2 = end + next.index + next[0].length;
        speak(buf.slice(0, end2));
        buf = buf.slice(end2);
      }
    }

    if (final && buf.trim()) speak(buf);
  }

  return {
    /** Chame para cada token do LLM. */
    pushToken(token) {
      if (done || aborted || !token) return;
      buf += token;
      flushCompleteSentences(false);
    },

    /** Fim do stream: sintetiza o restante e aguarda a fila esvaziar. */
    async finish() {
      if (done || aborted) return;
      flushCompleteSentences(true);
      done = true;
      await synthChain;
      if (send && !isCancelled()) send(JSON.stringify({ type: 'tts_done' }));
    },

    /** Algum chunk já foi (ou está sendo) gerado? */
    hasStarted() { return started; },

    /** Barge-in / nova mensagem: descarta tudo que estiver pendente. */
    abort() {
      aborted = true;
      done = true;
      buf = '';
    },
  };
}

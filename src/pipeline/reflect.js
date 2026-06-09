/**
 * Estágio 9 — Reflect (Reflexão Cognitiva)
 *
 * Roda em background após a resposta ser enviada ao usuário.
 * Analisa a troca user↔assistant e extrai fatos permanentes para memória.
 *
 * Inspirado no Cap. 6 do Kerneo: "ciclo de retroalimentação cognitiva".
 * O agente aprende com cada interação sem re-treinamento.
 */

import { callLLMText } from '../llm/router.js';
import { facts } from '../memory/index.js';

const REFLECT_PROMPT = `Você é um extrator de fatos cognitivos. Analise a conversa abaixo e extraia APENAS fatos permanentes e relevantes sobre o usuário ou sobre preferências/contexto dele.

Regras:
- Extraia somente fatos duráveis (nome, profissão, projetos, preferências, objetivos)
- Ignore fatos temporários, perguntas simples, ou conteúdo genérico
- Se não há nenhum fato relevante, retorne [] (array vazio)
- Retorne APENAS JSON válido, sem texto antes ou depois

Formato de saída:
[
  {"key": "chave_snake_case", "value": "valor conciso"}
]

Conversa:
USER: {userMessage}
ASSISTANT: {assistantMessage}

JSON:`;

/**
 * Extrai e persiste fatos da conversa em background (fire-and-forget).
 * Não bloqueia nem atrasa a resposta ao usuário.
 */
export function triggerReflection(userMessage, assistantMessage) {
  // Fire-and-forget: executa sem await para não bloquear o pipeline
  setImmediate(async () => {
    try {
      const prompt = REFLECT_PROMPT
        .replace('{userMessage}', userMessage.slice(0, 800))
        .replace('{assistantMessage}', assistantMessage.slice(0, 800));

      const raw = await callLLMText(prompt, '', 512, { profile: 'simple' });

      // Extrai JSON da resposta (tolerante a markdown ```json ... ```)
      const match = raw.match(/\[[\s\S]*\]/);
      if (!match) return;

      const extracted = JSON.parse(match[0]);
      if (!Array.isArray(extracted) || extracted.length === 0) return;

      let saved = 0;
      for (const item of extracted) {
        if (item?.key && item?.value && typeof item.key === 'string') {
          await facts.setWithEmbedding(item.key.toLowerCase().trim(), String(item.value).trim());
          saved++;
        }
      }

      if (saved > 0) {
        console.log(`  [reflect] ✓ ${saved} fato(s) aprendido(s)`);
      }
    } catch (err) {
      // Silencioso — reflexão nunca deve quebrar o fluxo principal
      console.warn(`  [reflect] ⚠ ${err.message?.slice(0, 60)}`);
    }
  });
}

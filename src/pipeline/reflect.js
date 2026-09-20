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
import { facts, sessionMeta, projects, episodes } from '../memory/index.js';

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

const TITLE_PROMPT = `Gere um título curto (3 a 6 palavras) em português para esta conversa, baseado na primeira mensagem do usuário.
O título deve capturar o assunto principal. Sem pontuação no final. Sem aspas.
Mensagem: {message}
Título:`;

/**
 * Gera título automático para a sessão se ainda não tiver um.
 * Chamado após a primeira troca da sessão.
 */
export async function generateSessionTitle(sessionId, firstMessage) {
  try {
    const existing = sessionMeta.get(sessionId);
    if (existing?.title) return; // já tem título

    const prompt = TITLE_PROMPT.replace('{message}', firstMessage.slice(0, 200));
    // Salto 3: extração de fato é tarefa utilitária → nano (1.5B local)
    const raw    = await callLLMText(prompt, '', 64, { profile: 'nano' });
    const title  = raw.trim().replace(/^["']|["']$/g, '').slice(0, 60);
    if (title.length > 2) sessionMeta.setTitle(sessionId, title);
  } catch { /* silencioso */ }
}

/**
 * Extrai e persiste fatos da conversa em background (fire-and-forget).
 * Não bloqueia nem atrasa a resposta ao usuário.
 */
export function triggerReflection(userMessage, assistantMessage, sessionId) {
  // Fire-and-forget: executa sem await para não bloquear o pipeline
  setImmediate(async () => {
    try {
      // Título automático de sessão (se for a 1ª mensagem da sessão)
      if (sessionId) generateSessionTitle(sessionId, userMessage).catch(() => {});

      // Memória EPISÓDICA: registra O QUE ACONTECEU nessa troca (significado + tempo).
      // Independe da extração de fatos abaixo — toda troca substancial vira episódio.
      if (userMessage.trim().length > 25) {
        const proj   = projects.getActive();
        const resumo = `Você: ${userMessage.slice(0, 160)} | Samuel: ${assistantMessage.slice(0, 160)}`
          .replace(/\s+/g, ' ').trim();
        episodes.add({ summary: resumo, sessionId, projectId: proj?.id || null, kind: 'turn' }).catch(() => {});
      }

      const prompt = REFLECT_PROMPT
        .replace('{userMessage}', userMessage.slice(0, 800))
        .replace('{assistantMessage}', assistantMessage.slice(0, 800));

      // Salto 3: reflexão leve → nano
      const raw = await callLLMText(prompt, '', 512, { profile: 'nano' });

      // Extrai JSON da resposta (tolerante a markdown ```json ... ```)
      const match = raw.match(/\[[\s\S]*\]/);
      if (!match) return;

      const extracted = JSON.parse(match[0]);
      if (!Array.isArray(extracted) || extracted.length === 0) return;

      // Salva no projeto ativo (se houver) ou na memória global
      const activeProject = projects.getActive();
      let saved = 0;

      for (const item of extracted) {
        if (!item?.key || !item?.value || typeof item.key !== 'string') continue;
        const k = item.key.toLowerCase().trim();
        const v = String(item.value).trim();

        if (activeProject) {
          projects.setFact(activeProject.id, k, v);
        }
        // Salva também na memória global (com contexto do projeto se ativo)
        await facts.setWithEmbedding(k, v);
        saved++;
      }

      if (saved > 0) {
        const ctx = activeProject ? ` [projeto: ${activeProject.name}]` : '';
        console.log(`  [reflect] ✓ ${saved} fato(s) aprendido(s)${ctx}`);
      }
    } catch (err) {
      // Silencioso — reflexão nunca deve quebrar o fluxo principal
      console.warn(`  [reflect] ⚠ ${err.message?.slice(0, 60)}`);
    }
  });
}

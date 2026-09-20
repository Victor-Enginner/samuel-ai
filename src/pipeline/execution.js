/**
 * Estágio 7 — Execution
 * Executa tools independentes em paralelo (Promise.all) e dependentes em sequência.
 *
 * Regra de independência:
 *   Tools são independentes quando nenhuma delas precisa do resultado de outra
 *   para executar. O único caso de dependência no Samuel é quando uma tool
 *   recebe como argumento um valor dinâmico de outra (ex: resultado de busca
 *   usado como input de outra tool). Como o LLM gera os argumentos antes da
 *   execução, todos os argumentos já são estáticos — portanto todas as tool
 *   calls de um mesmo plano são SEMPRE independentes entre si e rodam em paralelo.
 *
 *   Exceção: tools que modificam estado compartilhado (memory_op com action=save)
 *   são serializadas para evitar race conditions no SQLite.
 */

import { executeTool } from '../tools/executor.js';
import { callLLM, callLLMStream } from '../llm/router.js';
import { trackEvent } from '../learning/index.js';
import { analyzeExecution, verifyHint, reconcile } from './criticVerify.js';
import { looksLikeRefusal } from '../llm/refusal.js';

// Fallback anti-recusa: se a nuvem recusar um tema legítimo (falso positivo de
// alinhamento), refaz no Ollama local. Pode ser desligado com REFUSAL_FALLBACK=false.
const REFUSAL_FALLBACK = process.env.REFUSAL_FALLBACK !== 'false';

/**
 * Gera a resposta conversacional via streaming, mas SEGURA o começo (~1 frase)
 * para detectar recusa antes de emitir/falar. Se for recusa, descarta e refaz
 * no Ollama local (perfil 'offline'), que não tem o filtro agressivo da nuvem.
 * Retorna o texto final que deve ser salvo/retornado.
 */
async function streamConversational(ctx) {
  const { messages, profile, temperature } = ctx.stream;
  const maxTokens = ctx.stream.maxTokens || 4096;
  // OMNI_ROUTE: streaming herdando o requisito de reasoning definido no planGeneration
  const streamHints = { profile, sessionId: ctx.sessionId, needReasoning: ctx.stream.needReasoning || undefined };
  const GUARD_CHARS = 70; // segura ~1 frase curta antes de decidir

  let buf = '', full = '', flushed = false, refused = false;

  for await (const token of callLLMStream({
    messages, maxTokens, temperature, signal: ctx.abortSignal,
    hints: streamHints,
  })) {
    if (ctx.isCancelled?.()) { console.log('  [execution] stream abortado (barge-in)'); break; }
    if (!flushed) {
      buf += token;
      // decide quando já há frase/chars suficientes para julgar
      if (buf.length >= GUARD_CHARS || /[.!?\n]/.test(token)) {
        if (REFUSAL_FALLBACK && looksLikeRefusal(buf)) { refused = true; break; } // não emite nada
        flushed = true; full += buf; ctx.onStreamToken(buf);
      }
      continue;
    }
    full += token; ctx.onStreamToken(token);
  }

  // Resposta curta que terminou ainda dentro do buffer
  if (!flushed && !refused && buf) {
    if (REFUSAL_FALLBACK && looksLikeRefusal(buf)) refused = true;
    else { full += buf; ctx.onStreamToken(buf); }
  }

  if (!refused) return full;

  // RECUSA detectada → refaz LOCAL (Ollama). Nada foi emitido ainda, então o
  // usuário não vê nem ouve a recusa — só a resposta local.
  console.log('  [execution] ⚠ recusa da nuvem detectada — refazendo no Ollama local');
  let local = '';
  try {
    for await (const token of callLLMStream({
      messages, maxTokens, temperature, signal: ctx.abortSignal,
      hints: { profile: 'offline', forceLocal: true, sessionId: ctx.sessionId },
    })) {
      if (ctx.isCancelled?.()) break;
      local += token; ctx.onStreamToken(token);
    }
  } catch (e) {
    if (ctx.abortSignal?.aborted) throw e;
    console.warn('  [execution] retry local (stream) falhou:', e.message?.slice(0, 60));
  }

  if (!local.trim()) {
    // Ollama indisponível → tenta não-streamado; se ainda assim falhar, devolve o original
    try {
      const r = await callLLM({
        messages, maxTokens, signal: ctx.abortSignal,
        hints: { profile: 'offline', forceLocal: true, sessionId: ctx.sessionId },
      });
      local = r.content || '';
      if (local) ctx.onStreamToken(local);
    } catch { /* segue pro fallback abaixo */ }
  }
  return local.trim() || buf;
}

// Tools que escrevem estado — executadas em sequência para evitar race condition
const SEQUENTIAL_TOOLS = new Set(['memory_op', 'skill_create', 'skill_remove', 'file_io']);

export function injectRuntimeArgs(toolName, args, ctx) {
  const tool = (ctx.tools || []).find(t => t.name === toolName);
  const props = tool?.parameters?.properties || {};
  const next = { ...(args || {}) };
  if (props.session_id && !next.session_id && ctx.sessionId) next.session_id = ctx.sessionId;
  if (props.sessionId && !next.sessionId && ctx.sessionId) next.sessionId = ctx.sessionId;
  return next;
}

/**
 * Agrupa tool calls em batches:
 *   - Tools de escrita ficam sozinhas no próprio batch (sequencial)
 *   - Todas as demais formam um único batch paralelo
 *
 * Retorna array de batches, cada batch é um array de tool calls.
 */
function buildBatches(plan) {
  const batches  = [];
  let   parallel = [];

  for (const tc of plan) {
    const name = tc.function?.name;
    if (SEQUENTIAL_TOOLS.has(name)) {
      // Despeja paralelas acumuladas antes
      if (parallel.length > 0) { batches.push(parallel); parallel = []; }
      // Tool de escrita: batch solo
      batches.push([tc]);
    } else {
      parallel.push(tc);
    }
  }

  if (parallel.length > 0) batches.push(parallel);
  return batches;
}

export async function execution(ctx) {
  // Se não há tools para executar, o LLM responde diretamente.
  if (!ctx.plan || ctx.plan.length === 0) {

    // Caso conversa pura: planGeneration adiou a geração para streamarmos aqui.
    // O TTS começa a falar por frase enquanto o modelo gera → latência percebida baixa.
    if (ctx.stream?.messages && ctx.onStreamToken) {
      let responseText = '';
      try {
        responseText = await streamConversational(ctx);
      } catch (streamErr) {
        if (ctx.abortSignal?.aborted) throw streamErr;
        console.warn(`  [execution] stream conversacional falhou, fallback: ${streamErr.message?.slice(0, 60)}`);
        const r = await callLLM({
          messages:  ctx.stream.messages,
          maxTokens: ctx.stream.maxTokens || 4096,
          signal:    ctx.abortSignal,
          hints:     { profile: ctx.stream.profile, sessionId: ctx.sessionId },
        });
        responseText = r.content || '';
        // Mesmo no fallback não-streamado: troca recusa da nuvem por resposta local
        if (REFUSAL_FALLBACK && looksLikeRefusal(responseText)) {
          console.log('  [execution] ⚠ recusa no fallback — refazendo no Ollama local');
          try {
            const lr = await callLLM({
              messages: ctx.stream.messages, maxTokens: ctx.stream.maxTokens || 4096, signal: ctx.abortSignal,
              hints: { profile: 'offline', forceLocal: true, sessionId: ctx.sessionId },
            });
            if (lr.content?.trim()) responseText = lr.content;
          } catch { /* mantém o texto original */ }
        }
      }
      if (!responseText) responseText = 'Desculpe, não consegui formular uma resposta agora.';
      return { stop: true, response: responseText, context: { response: responseText } };
    }

    const directResponse = ctx.llmResponse?.content;
    if (directResponse) {
      return {
        stop: true,
        response: directResponse,
        context: { response: directResponse },
      };
    }
    return {};
  }

  // Executa batches em ordem; dentro de cada batch, todas as tools rodam em paralelo
  const toolResults = [];
  const batches     = buildBatches(ctx.plan);
  const totalTools  = ctx.plan.length;
  const isParallel  = batches.some(b => b.length > 1);

  if (isParallel) {
    const names = ctx.plan.map(tc => tc.function?.name).join(', ');
    console.log(`  [execution] ⚡ paralelo: ${names}`);
    ctx.onUpdate({ message: `Executando ${totalTools} tools em paralelo...` });
  }

  for (const batch of batches) {
    if (batch.length === 1) {
      // Execução singular — mantém log individual
      const tc      = batch[0];
      const toolName = tc.function?.name;
      let   toolArgs = {};
      try { toolArgs = JSON.parse(tc.function?.arguments || '{}'); } catch { toolArgs = {}; }
      toolArgs = injectRuntimeArgs(toolName, toolArgs, ctx);

      console.log(`  [execution] → ${toolName}`, toolArgs);
      if (!isParallel) ctx.onUpdate({ message: `Executando: ${toolName}...` });

      // Progresso de mídia em tempo real: tools de geração (imagem/vídeo) emitem
      // eventos que viram WS media_progress → card animado na interface.
      const mediaContext = {
        onProgress: (event) => ctx.onUpdate({
          type: 'media_progress',
          ...event,
          sessionId: ctx.sessionId,
        }),
      };

      const result = await executeTool(toolName, toolArgs, ctx.tools, mediaContext);
      toolResults.push({ toolName, result, toolCallId: tc.id || `call_${toolName}` });
      ctx.toolsUsed.push(toolName);
      trackEvent('tool_used', { tool: toolName });

    } else {
      // Execução paralela — todas as tools do batch disparam ao mesmo tempo
      const names = batch.map(tc => tc.function?.name).join(' + ');
      console.log(`  [execution] ⚡ batch paralelo [${names}]`);

      const batchPromises = batch.map(async (tc) => {
        const toolName = tc.function?.name;
        let   toolArgs = {};
        try { toolArgs = JSON.parse(tc.function?.arguments || '{}'); } catch { toolArgs = {}; }
        toolArgs = injectRuntimeArgs(toolName, toolArgs, ctx);

        const mediaContext = {
          onProgress: (event) => ctx.onUpdate({
            type: 'media_progress',
            ...event,
            sessionId: ctx.sessionId,
          }),
        };
        const result = await executeTool(toolName, toolArgs, ctx.tools, mediaContext);
        return { toolName, result, toolCallId: tc.id || `call_${toolName}` };
      });

      const batchResults = await Promise.all(batchPromises);
      for (const r of batchResults) {
        toolResults.push(r);
        ctx.toolsUsed.push(r.toolName);
        trackEvent('tool_used', { tool: r.toolName });
      }
    }
  }

  // Segunda chamada ao LLM para formular resposta com os resultados
  // Garante que o llmResponse tem tool_calls para o histórico
  const assistantMsg = {
    role: 'assistant',
    content: ctx.llmResponse?.content || '', // '' (não null) — Ollama rejeita content nulo
    tool_calls: ctx.plan.map(tc => ({
      id: tc.id || `call_${tc.function?.name}`,
      type: 'function',
      function: { name: tc.function?.name, arguments: tc.function?.arguments || '{}' },
    })),
  };

  const voiceToneMap = {
    jarvis:    'Responda como JARVIS: profissional, preciso. Use "senhor" ou o nome do usuário. Sem emojis.',
    morpheus:  'Responda como Morpheus: filosófico, profundo. Confirme a ação com uma metáfora breve.',
    hal9000:   'Responda como HAL 9000: calmo, deliberado, frio. Frases curtas. Sem ponto de exclamação.',
    default:   'Responda em português brasileiro de forma direta e natural. Sem emojis.',
  };
  const voice     = ctx.voice || 'jarvis';
  const voiceTone = voiceToneMap[voice] || voiceToneMap.default;
  const name      = process.env.ASSISTANT_NAME || 'Samuel';

  // ── Critic Verify (estágio 15): analisa se as tools deram certo ────────────
  const verify = analyzeExecution(toolResults);
  if (!verify.verified) console.log(`  [criticVerify] ${verify.okCount} ok / ${verify.failedCount} falha(s)`);

  const voiceFriendly = ctx.inputSource === 'voice'
    ? '\nResposta FALADA em conversa de voz ao vivo: no máximo 2 frases curtas confirmando o resultado. Sem listas.'
    : '';

  const messages = [
    { role: 'system', content: `Você é ${name}, assistente local rodando no Windows. ${voiceTone}\nNUNCA use markdown, asteriscos ou emojis. Após executar uma tool com sucesso, confirme em 1 frase o que foi feito.${voiceFriendly}${verifyHint(verify)}` },
    { role: 'user', content: ctx.userMessage },
    assistantMsg,
    ...toolResults.map((tr) => ({
      role: 'tool',
      tool_call_id: tr.toolCallId || `call_${tr.toolName}`,
      content: JSON.stringify(tr.result ?? { ok: true }), // nunca undefined/null
    })),
  ];

  let responseText = '';

  // Segunda chamada: só formata resultado das tools → sempre 'simple' (rápido)
  // OMNI_ROUTE: declara o requisito de tools para o meta-roteador escolher a chain ideal
  const execHints = { profile: 'simple', sessionId: ctx.sessionId, needTools: true };

  // Modo voz (sessão duplex): confirmação curta → menos tokens gerados → turno mais rápido
  const execMaxTokens = ctx.inputSource === 'voice' ? 400 : 2048;
  if (ctx.onStreamToken) {
    try {
      for await (const token of callLLMStream({ messages, maxTokens: execMaxTokens, signal: ctx.abortSignal, hints: execHints })) {
        if (ctx.isCancelled?.()) { console.log('  [execution] stream abortado (barge-in)'); break; }
        responseText += token;
        ctx.onStreamToken(token);
      }
      if (!responseText) responseText = 'Tarefa concluída.';
    } catch (streamErr) {
      if (ctx.abortSignal?.aborted) throw streamErr;
      console.warn(`  [execution] streaming falhou, fallback: ${streamErr.message?.slice(0, 60)}`);
      const r = await callLLM({ messages, maxTokens: execMaxTokens, signal: ctx.abortSignal, hints: execHints });
      responseText = r.content || 'Tarefa concluída.';
    }
  } else {
    const r = await callLLM({ messages, maxTokens: execMaxTokens, signal: ctx.abortSignal, hints: execHints });
    responseText = r.content || 'Tarefa concluída.';
  }

  // Critic Verify: reconcilia a resposta com a realidade (corrige "deu certo" falso).
  // No caminho streamado o cliente já viu o texto, mas a versão salva/retornada fica honesta.
  responseText = reconcile(verify, responseText);

  return {
    stop: true,
    response: responseText,
    context: { response: responseText, toolResults, verified: verify.verified },
  };
}

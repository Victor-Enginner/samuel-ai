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

// Tools que escrevem estado — executadas em sequência para evitar race condition
const SEQUENTIAL_TOOLS = new Set(['memory_op', 'skill_create', 'skill_remove', 'file_io']);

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
  // Se não há tools para executar, o LLM respondeu diretamente
  if (!ctx.plan || ctx.plan.length === 0) {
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

      console.log(`  [execution] → ${toolName}`, toolArgs);
      if (!isParallel) ctx.onUpdate({ message: `Executando: ${toolName}...` });

      const result = await executeTool(toolName, toolArgs, ctx.tools);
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

        const result = await executeTool(toolName, toolArgs, ctx.tools);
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
    content: ctx.llmResponse?.content || null,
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

  const messages = [
    { role: 'system', content: `Você é ${name}, assistente local rodando no Windows. ${voiceTone}\nNUNCA use markdown, asteriscos ou emojis. Após executar uma tool com sucesso, confirme em 1 frase o que foi feito.` },
    { role: 'user', content: ctx.userMessage },
    assistantMsg,
    ...toolResults.map((tr) => ({
      role: 'tool',
      tool_call_id: tr.toolCallId,
      content: JSON.stringify(tr.result),
    })),
  ];

  let responseText = '';

  // Segunda chamada: só formata resultado das tools → sempre 'simple' (rápido)
  const execHints = { profile: 'simple' };

  if (ctx.onStreamToken) {
    try {
      for await (const token of callLLMStream({ messages, maxTokens: 512, hints: execHints })) {
        responseText += token;
        ctx.onStreamToken(token);
      }
      if (!responseText) responseText = 'Tarefa concluída.';
    } catch (streamErr) {
      console.warn(`  [execution] streaming falhou, fallback: ${streamErr.message?.slice(0, 60)}`);
      const r = await callLLM({ messages, maxTokens: 512, hints: execHints });
      responseText = r.content || 'Tarefa concluída.';
    }
  } else {
    const r = await callLLM({ messages, maxTokens: 512, hints: execHints });
    responseText = r.content || 'Tarefa concluída.';
  }

  return {
    stop: true,
    response: responseText,
    context: { response: responseText, toolResults },
  };
}

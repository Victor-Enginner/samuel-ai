/**
 * Internal Agents Module — Execução de agentes especialistas internos
 * 
 * Este módulo fornece:
 *   - Execução de especialistas internos (pesquisador, roteirista, etc.)
 *   - Execução de workflows multi-especialistas
 *   - Integração com o sistema de ferramentas nativas
 */

import { callLLM } from '../llm/router.js';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ESPECIALISTAS INTERNOS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Descrições dos especialistas para contexto
const SPECIALIST_DESCRIPTIONS = {
  pesquisador: `Você é um PESQUISADOR especializado. Seu objetivo é encontrar informações precisas, verificar fatos, buscar referências e fontes confiáveis. Sempre cite suas fontes quando possível. Se não tiver certeza, diga que não encontrou a informação.`,
  
  roteirista: `Você é um ROTEIRISTA criativo. Seu objetivo é criar estruturas narrativas, roteiros, scripts e conteúdo engajador. Pense em enredo, personagens, diálogos e ritmo. Seja criativo e original.`,
  
  diretor_visual: `Você é um DIRETOR VISUAL. Seu objetivo é gerar prompts detalhados para criação de imagens, vídeos, designs e arte visual. Descreva cenas, estilos, cores, composição, iluminação e qualquer detalhe relevante para geração de mídia visual.`,
  
  editor_assistente: `Você é um EDITOR ASSISTENTE. Seu objetivo é criar checklists de montagem, revisar conteúdo, verificar consistência e qualidade. Aponte erros, sugestões de melhoria e organize informações de forma clara.`,
  
  revisor: `Você é um REVISOR de qualidade. Seu objetivo é verificar a qualidade do conteúdo, identificar riscos, erros de fato, problemas de segurança e sugerir melhorias. Seja meticuloso e crítico construtivo.`,
  
  publicador: `Você é um PUBLICADOR. Seu objetivo é preparar conteúdo para publicação: criar títulos chamativos, descrições detalhadas, tags relevantes, e otimizar para SEO e engajamento.`,
  
  chimera_engine: `Você é o CHIMERA ENGINE - Sistema de simulação multi-agente baseada em MITRE ATT&CK. Seu objetivo é simular ataques cibernéticos, defender sistemas, e testar cenários de segurança. Use seu conhecimento de táticas, técnicas e procedimentos.`,
};

// Prompts específicos por especialista
const SPECIALIST_PROMPTS = {
  pesquisador: `você é um pesquisador. encontre informações precisas e verifique fatos. cite suas fontes.`,
  roteirista: `você é um roteirista criativo. crie uma estrutura narrativa ou conteúdo engajador.`,
  diretor_visual: `você é um diretor visual. gere um prompt detalhado para criação de imagem/vídeo/design.`,
  editor_assistente: `você é um editor assistente. crie um checklist de montagem ou revise o conteúdo.`,
  revisor: `você é um revisor. verifique a qualidade, identifique riscos e sugira melhorias.`,
  publicador: `você é um publicador. crie um título chamativo, descrição detalhada e tags para este conteúdo.`,
  chimera_engine: `você é o Chimera Engine. simule um cenário de segurança cibernética usando MITRE ATT&CK.`,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXECUÇÃO DE ESPECIALISTAS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Executar um especialista interno específico
 * 
 * @param {string} specialistId - ID do especialista
 * @param {string|Object} task - Tarefa a executar
 * @returns {Promise<Object>} - Resultado da execução
 */
export async function runInternalSpecialist(specialistId, task) {
  const specialist = SPECIALIST_DESCRIPTIONS[specialistId];
  const prompt = SPECIALIST_PROMPTS[specialistId];
  
  if (!specialist || !prompt) {
    throw new Error(`Specialist not found: ${specialistId}`);
  }
  
  // Construir prompt final
  const finalPrompt = `
${specialist}

TAREFA: ${typeof task === 'string' ? task : JSON.stringify(task)}

Instruções:
- Cumpra a tarefa com precisão
- Mantenha o tom e papel descritos acima
- Seja direto e objetivo
- Retorne apenas o resultado, sem explicações adicionais desnecessárias
  `;
  
  try {
    const result = await callLLM({
      prompt: finalPrompt,
      role: 'specialist',
      maxTokens: 2000,
      temperature: 0.3,
    });
    
    return {
      success: true,
      specialist: specialistId,
      result: result.text || result.content || result,
      prompt: finalPrompt,
    };
  } catch (err) {
    return {
      success: false,
      specialist: specialistId,
      error: err.message,
    };
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXECUÇÃO DE WORKFLOWS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Ordem padrão de workflow para tarefas que requerem múltiplos especialistas
const DEFAULT_WORKFLOW_ORDER = [
  'pesquisador',      // 1. Pesquisar informações
  'roteirista',      // 2. Criar estrutura
  'diretor_visual',  // 3. Gerar prompts visuais
  'editor_assistente', // 4. Organizar e revisar
  'revisor',         // 5. Verificar qualidade
  'publicador',      // 6. Preparar para publicação
];

/**
 * Executar um workflow completo com múltiplos especialistas
 * 
 * @param {Object} options - Opções do workflow
 * @param {string} options.task - Tarefa principal
 * @param {Array<string>} options.specialists - Lista de especialistas (opcional)
 * @param {Object} options.context - Contexto adicional
 * @returns {Promise<Object>} - Resultado do workflow
 */
export async function runInternalWorkflow(options = {}) {
  const {
    task,
    specialists: customSpecialists,
    context = {},
  } = options;
  
  if (!task) {
    throw new Error('Task is required for workflow execution');
  }
  
  // Usar especialistas customizados ou ordem padrão
  const specialists = customSpecialists || DEFAULT_WORKFLOW_ORDER;
  
  const results = [];
  let accumulatedContext = { ...context, originalTask: task };
  
  for (const specialistId of specialists) {
    try {
      const result = await runInternalSpecialist(specialistId, {
        ...task,
        context: accumulatedContext,
        previousResults: results,
      });
      
      results.push({
        specialist: specialistId,
        ...result,
      });
      
      // Adicionar resultado ao contexto acumulado
      accumulatedContext = {
        ...accumulatedContext,
        [specialistId]: result.result,
        lastSpecialist: specialistId,
        lastResult: result.result,
      };
    } catch (err) {
      results.push({
        specialist: specialistId,
        success: false,
        error: err.message,
      });
    }
  }
  
  // Resumo final
  const successfulResults = results.filter(r => r.success);
  const finalOutput = successfulResults.length > 0 
    ? successfulResults[successfulResults.length - 1].result
    : null;
  
  return {
    success: successfulResults.length > 0,
    task,
    specialists: specialists,
    results,
    finalOutput,
    summary: `Workflow concluído: ${successfulResults.length}/${specialists.length} especialistas executados com sucesso`,
    ...accumulatedContext,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LISTAGEM DE ESPECIALISTAS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Listar todos os especialistas internos disponíveis
 */
export function listInternalSpecialists() {
  return Object.keys(SPECIALIST_DESCRIPTIONS).map(id => ({
    id,
    name: id.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
    description: SPECIALIST_DESCRIPTIONS[id].split('.')[0] + '.',
  }));
}

/**
 * Obter informações de um especialista específico
 */
export function getSpecialistInfo(specialistId) {
  return {
    id: specialistId,
    name: specialistId.replace(/_/g, ' '),
    description: SPECIALIST_DESCRIPTIONS[specialistId],
    prompt: SPECIALIST_PROMPTS[specialistId],
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT DEFAULT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default {
  runInternalSpecialist,
  runInternalWorkflow,
  listInternalSpecialists,
  getSpecialistInfo,
  SPECIALIST_DESCRIPTIONS,
  DEFAULT_WORKFLOW_ORDER,
};

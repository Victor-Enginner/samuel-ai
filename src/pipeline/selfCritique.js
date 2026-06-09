/**
 * Estágio 5 — Self Critique
 * Se o LLM quer executar tools, valida se faz sentido
 */

export async function selfCritique(ctx) {
  // Se não há plano de tools, só passa adiante
  if (!ctx.plan || ctx.plan.length === 0) {
    return {};
  }

  // Verifica se as tools solicitadas existem
  const availableToolNames = ctx.tools.map(t => t.name);
  const validPlan = ctx.plan.filter(tc => {
    const toolName = tc.function?.name;
    if (!availableToolNames.includes(toolName)) {
      console.warn(`  [selfCritique] Tool desconhecida ignorada: ${toolName}`);
      return false;
    }
    return true;
  });

  return { context: { plan: validPlan } };
}

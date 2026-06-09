/**
 * Estágio 8 — Finalize
 * Traduz erros técnicos para linguagem humana e garante uma resposta
 */

function stripMarkdown(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')   // **bold**
    .replace(/\*(.+?)\*/g,     '$1')   // *italic*
    .replace(/__(.+?)__/g,     '$1')   // __bold__
    .replace(/_(.+?)_/g,       '$1')   // _italic_
    .replace(/#{1,6}\s+/g,     '')     // # headings
    .replace(/`{1,3}[^`]*`{1,3}/g, '') // `code`
    .replace(/\[(.+?)\]\(.+?\)/g, '$1') // [links](url)
    .replace(/^\s*[-*+]\s+/gm, '')     // listas
    .replace(/^\s*\d+\.\s+/gm, '')     // listas numeradas
    .replace(/\n{3,}/g, '\n\n')        // excesso de linhas em branco
    .trim();
}

export async function finalize(ctx) {
  // Se já tem resposta, limpa markdown e garante que é string
  if (ctx.response) {
    return {
      context: { response: stripMarkdown(String(ctx.response)) },
    };
  }

  // Trata erros de forma amigável
  if (ctx.error) {
    const err = ctx.error;
    let friendlyMessage = 'Ocorreu um problema e não consegui completar sua solicitação.';

    if (err.message?.includes('API key')) {
      friendlyMessage = '🔑 Chave de API inválida ou não configurada. Verifique seu arquivo .env.';
    } else if (err.message?.includes('fetch') || err.message?.includes('network') || err.message?.includes('ECONNREFUSED')) {
      friendlyMessage = '🌐 Sem conexão com o servidor de IA. Verifique sua internet ou se o Ollama está rodando.';
    } else if (err.message?.includes('rate limit') || err.message?.includes('429')) {
      friendlyMessage = '⏳ Limite de requisições atingido. Aguarde um momento e tente novamente.';
    } else if (err.message?.includes('timeout')) {
      friendlyMessage = '⏱️ A operação demorou muito. Tente novamente.';
    }

    return {
      context: { response: friendlyMessage },
      stop: true,
      response: friendlyMessage,
    };
  }

  // Fallback
  const fallback = 'Desculpe, não consegui processar sua mensagem. Tente reformular.';
  return {
    context: { response: fallback },
    stop: true,
    response: fallback,
  };
}

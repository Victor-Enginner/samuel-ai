/**
 * nameGuard — impede que o nome do ASSISTENTE seja gravado como nome do USUÁRIO.
 * Real (2026-09-20): `nome = "Samuel"` e `nome_usuario = "Samuel"` na memória → o reflexo dizia "Samuel online, Samuel"
 * e a saudação "Presente, Samuel". A extração de fatos leu o vocativo ("ei Samuel…") como se fosse o nome do usuário.
 */
export const NAME_KEYS = new Set(['nome', 'nome_usuario', 'nome_do_usuario', 'user_name', 'username', 'usuario']);

export function isAssistantNameAsUser(key, value, assistant = process.env.ASSISTANT_NAME || 'Samuel') {
  return NAME_KEYS.has(String(key).toLowerCase().trim()) && String(value ?? '').trim().toLowerCase() === String(assistant).trim().toLowerCase();
}

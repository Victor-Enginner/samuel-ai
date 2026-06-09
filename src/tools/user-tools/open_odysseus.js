/**
 * Skill: open_odysseus
 * Abre o Odysseus AI na porta 7000 com credenciais automáticas no navegador padrão
 * Criada automaticamente pelo Samuel AI
 */

export default {
  name: 'open_odysseus',
  description: '{{DESCRIPTION}}',
  parameters: {
  "type": "object",
  "properties": {},
  "required": []
},

  async execute(args) {
    // código da função execute aqui
const { exec } = await import('child_process');
const { open } = await import('open');

try {
  // Verifica se o serviço está rodando na porta 7000
  const { execSync } = await import('child_process');
  try {
    execSync('netstat -ano | findstr :7000', { stdio: 'ignore' });
  } catch {
    throw new Error('Serviço Odysseus AI não está rodando na porta 7000');
  }

  // Abre no navegador com credenciais automáticas
  const url = 'http://localhost:7000?username=admin&password=admin123';
  await open(url);
  return { success: true, message: 'Odysseus AI aberto com sucesso no navegador' };
} catch (error) {
  return { error: true, message: `Falha ao abrir Odysseus AI: ${error.message}` };
}
  },
};

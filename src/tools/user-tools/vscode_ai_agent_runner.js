/**
 * Skill: vscode_ai_agent_runner
 * Abre o painel de chat do Copilot no VS Code e envia automaticamente um prompt para execução
 * Criada automaticamente pelo Samuel AI
 */

export default {
  name: 'vscode_ai_agent_runner',
  description: '{{DESCRIPTION}}',
  parameters: {
  "type": "object",
  "properties": {
    "prompt": {
      "type": "string",
      "description": "Prompt a ser enviado para o painel de chat do Copilot no VS Code"
    },
    "waitForFocus": {
      "type": "boolean",
      "default": true,
      "description": "Espera até que o painel de chat do Copilot esteja focado antes de enviar o prompt"
    }
  },
  "required": [
    "prompt"
  ]
},

  async execute(args) {
    // Código da função execute aqui
const { exec } = await import('child_process');
const { setTimeout } = await import('timers/promises');

const vscodePath = process.env.VSAPPIDDIR || 'code';
const isWindows = process.platform === 'win32';

try {
  // Abre o painel de chat do Copilot
  await exec(`${vscodePath} --command "workbench.view.chat"`, { windowsHide: true });

  if (args.waitForFocus) {
    // Aguarda o painel de chat estar focado (simplificação - VS Code não expõe isso diretamente)
    await setTimeout(1000);
  }

  // Envia o prompt para o painel de chat
  const command = `${vscodePath} --command "workbench.action.chat.sendPrompt" --command-args "${encodeURIComponent(args.prompt)}"`;
  await exec(command, { windowsHide: true });

  return {
    success: true,
    message: "Prompt enviado com sucesso para o painel de chat do Copilot no VS Code"
  };
} catch (error) {
  return {
    error: true,
    message: `Falha ao enviar prompt para o Copilot: ${error.message}`
  };
}
  },
};

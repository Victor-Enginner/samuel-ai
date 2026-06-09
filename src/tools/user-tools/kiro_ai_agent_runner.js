/**
 * Skill: kiro_ai_agent_runner
 * Executa um comando diretamente na interface do Kiro IDE
 * Criada automaticamente pelo Samuel AI
 */

export default {
  name: 'kiro_ai_agent_runner',
  description: '{{DESCRIPTION}}',
  parameters: {
  "type": "object",
  "properties": {
    "comando": {
      "type": "string",
      "description": "Comando a ser executado"
    }
  },
  "required": [
    "comando"
  ]
},

  async execute(args) {
    // código da função execute aqui
const { exec } = await import('child_process');
const { spawn } = await import('child_process');
const comando = args.comando;
const child = spawn(comando, { shell: true });
child.stdout.on('data', (data) => {
  console.log(`stdout: ${data}`);
});
child.stderr.on('data', (data) => {
  console.error(`stderr: ${data}`);
});
child.on('close', (code) => {
  console.log(`child process exited with code ${code}`);
  if (code === 0) {
    return { success: true, message: 'Comando executado com sucesso' };
  } else {
    return { error: 'Erro ao executar comando' };
  }
});
  },
};

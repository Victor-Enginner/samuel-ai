/**
 * Skill: open_router_free_llm
 * Executa texto no chat com Open Router Free de LLM
 * Criada automaticamente pelo Samuel AI
 */

export default {
  name: 'open_router_free_llm',
  description: '{{DESCRIPTION}}',
  parameters: {
  "type": "object",
  "properties": {
    "texto": {
      "type": "string",
      "description": "Texto a ser executado no chat"
    }
  },
  "required": [
    "texto"
  ]
},

  async execute(args) {
    // código da função execute aqui
const { exec } = await import('child_process');
const path = await import('path');
const https = await import('https');

async function execute(args) {
  try {
    // Configuração do Open Router Free de LLM
    const openRouterFreeUrl = 'https://openrouterfree.com/api/v1/languages';
    const apiKey = 'SEU_CHAVE_API_AQUI';

    // Criação da solicitação HTTP
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        text: args.texto
      })
    };

    // Envio da solicitação e obtenção da resposta
    const response = await new Promise(resolve => {
      const req = https.request(options, res => {
        resolve(res);
      });
      req.on('error', error => {
        throw error;
      });
      req.end();
    });

    // Processamento da resposta
    const responseBody = await response.json();
    const output = responseBody.output;

    // Execução do texto no chat
    const command = `echo '${output}' | clip`; // Utiliza o clipboard para executar o texto no chat
    exec(command);

    return {
      success: true
    };
  } catch (error) {
    console.error(error);
    return {
      error: error.message
    };
  }
}

  },
};

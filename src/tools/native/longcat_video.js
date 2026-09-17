/**
 * Tool: longcat_video
 * Geração de vídeos com Meituan LongCat via wrapper Cog
 * 
 * LongCat-Video é um modelo de geração de vídeo da Meituan
 * Este tool usa o wrapper cog-longcat para facilitar o uso
 * GitHub: https://github.com/lucataco/cog-longcat
 * Original: https://github.com/meituan/LongCat-Video
 * 
 * Requisitos:
 * - Configure COG_API_KEY no .env
 * - Ou use o endpoint do Replicate se disponível
 */

import fetch from 'node-fetch';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const execAsync = promisify(exec);

export default {
  name: 'longcat_video',
  description: 'Gera vídeos usando o modelo LongCat-Video da Meituan. Suporta geração a partir de prompts de texto e imagens.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'generate',          // Gerar vídeo a partir de prompt
          'generate_from_image', // Gerar vídeo a partir de imagem + prompt
          'list_models',       // Listar modelos disponíveis
          'check_status',      // Verificar status de uma geração
        ],
        required: true,
      },
      
      // Parâmetros de geração
      prompt: {
        type: 'string',
        description: 'Prompt de texto descrevendo o vídeo',
      },
      negative_prompt: {
        type: 'string',
        description: 'Prompt negativo (o que não incluir)',
      },
      image_url: {
        type: 'string',
        description: 'URL da imagem base para geração (para generate_from_image)',
      },
      image_path: {
        type: 'string',
        description: 'Caminho local da imagem base',
      },
      
      // Configurações de vídeo
      duration: {
        type: 'number',
        description: 'Duração do vídeo em segundos',
        default: 4,
        minimum: 1,
        maximum: 8,
      },
      width: {
        type: 'number',
        description: 'Largura do vídeo em pixels',
        default: 512,
      },
      height: {
        type: 'number',
        description: 'Altura do vídeo em pixels',
        default: 512,
      },
      fps: {
        type: 'number',
        description: 'FPS do vídeo',
        default: 24,
      },
      
      // Parâmetros de modelo
      model: {
        type: 'string',
        description: 'Nome do modelo LongCat a ser usado',
        default: 'lucataco/longcat-7b',
      },
      seed: {
        type: 'number',
        description: 'Seed para reprodutibilidade',
      },
      
      // Configuração de API
      api_key: {
        type: 'string',
        description: 'Chave API do Cog (ou Replicate)',
      },
      provider: {
        type: 'string',
        description: 'Provedor de inferência',
        enum: ['cog', 'replicate', 'local'],
        default: 'cog',
      },
      
      // Saída
      output_path: {
        type: 'string',
        description: 'Caminho para salvar o vídeo gerado',
        default: 'output/longcat_video.mp4',
      },
      
      // Callback
      job_id: {
        type: 'string',
        description: 'ID do job para verificar status',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action, api_key: providedKey } = params;
    const apiKey = providedKey || process.env.COG_API_KEY || process.env.REPLICATE_API_TOKEN;
    const provider = params.provider || 'cog';

    try {
      switch (action) {
        case 'generate':
          return await generateVideo(params, apiKey, provider);

        case 'generate_from_image':
          return await generateFromImage(params, apiKey, provider);

        case 'list_models':
          return await listModels(apiKey, provider);

        case 'check_status':
          return await checkStatus(params.job_id, apiKey, provider);

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação no LongCat: ${err.message}`,
        action,
        provider,
        instructions: getInstructions(provider),
      };
    }
  },
};

/**
 * Gera vídeo a partir de prompt
 */
async function generateVideo(params, apiKey, provider) {
  const { prompt, negative_prompt, duration = 4, width = 512, height = 512, fps = 24, model = 'lucataco/longcat-7b', seed, output_path } = params;

  if (!prompt) {
    return {
      error: 'prompt é obrigatório para action: "generate"',
      examples: [
        'Um gato andando em um parque ensolarado',
        'Pôr do sol sobre o oceano',
        'Cidade futurista à noite',
      ],
    };
  }

  if (!apiKey) {
    return {
      error: `Chave API não configurada para ${provider}`,
      instructions: getInstructions(provider),
    };
  }

  switch (provider) {
    case 'cog':
      return await generateWithCog({ prompt, negative_prompt, duration, width, height, fps, model, seed, output_path }, apiKey);

    case 'replicate':
      return await generateWithReplicate({ prompt, negative_prompt, duration, width, height, fps, model, seed, output_path }, apiKey);

    case 'local':
      return await generateWithLocal(params);

    default:
      return { error: `Provedor desconhecido: ${provider}` };
  }
}

/**
 * Gera vídeo a partir de imagem
 */
async function generateFromImage(params, apiKey, provider) {
  const { prompt, image_url, image_path, duration = 4, width = 512, height = 512, fps = 24, model = 'lucataco/longcat-7b', seed, output_path } = params;

  if (!prompt) {
    return { error: 'prompt é obrigatório para action: "generate_from_image"' };
  }

  if (!image_url && !image_path) {
    return { error: 'Informe image_url ou image_path para geração a partir de imagem' };
  }

  if (!apiKey) {
    return {
      error: `Chave API não configurada para ${provider}`,
      instructions: getInstructions(provider),
    };
  }

  switch (provider) {
    case 'cog':
      return await generateFromImageWithCog({ prompt, image_url, image_path, duration, width, height, fps, model, seed, output_path }, apiKey);

    case 'replicate':
      return await generateFromImageWithReplicate({ prompt, image_url, image_path, duration, width, height, fps, model, seed, output_path }, apiKey);

    default:
      return { error: `Provedor desconhecido: ${provider}` };
  }
}

/**
 * Lista modelos disponíveis
 */
async function listModels(apiKey, provider) {
  switch (provider) {
    case 'cog':
      return await listCogModels(apiKey);

    case 'replicate':
      return await listReplicateModels(apiKey);

    default:
      return {
        models: [
          'lucataco/longcat-7b',
          'lucataco/longcat-14b',
          'meituan/longcat-video-7b',
          'meituan/longcat-video-14b',
        ],
        message: 'Modelos LongCat conhecidos',
      };
  }
}

/**
 * Verifica status de uma geração
 */
async function checkStatus(jobId, apiKey, provider) {
  if (!jobId) {
    return { error: 'job_id é obrigatório para action: "check_status"' };
  }

  switch (provider) {
    case 'cog':
      return await checkCogStatus(jobId, apiKey);

    case 'replicate':
      return await checkReplicateStatus(jobId, apiKey);

    default:
      return { error: `Provedor desconhecido: ${provider}` };
  }
}

// ============= Cog Implementation =============

async function generateWithCog(params, apiKey) {
  const { prompt, negative_prompt, duration, width, height, fps, model, seed, output_path } = params;

  const payload = {
    prompt,
    width,
    height,
    duration,
    fps,
    seed,
  };

  if (negative_prompt) {
    payload.negative_prompt = negative_prompt;
  }

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    'User-Agent': 'SamuelAI/1.0',
  };

  const response = await fetch(`https://api.cog.ai/v1/models/${model}/predictions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na API do Cog: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  // Se for assíncrono, retornar job_id
  if (data.id) {
    return {
      success: true,
      job_id: data.id,
      status: data.status || 'pending',
      message: 'Geração iniciada. Use action: "check_status" para verificar progresso.',
      urls: data.urls || [],
    };
  }

  // Se já retornar o resultado
  return {
    success: true,
    video_url: data.video || data.url || data.output?.[0],
    output: data.output,
    model,
  };
}

async function generateFromImageWithCog(params, apiKey) {
  const { prompt, image_url, image_path, duration, width, height, fps, model, seed, output_path } = params;

  let imageData;
  if (image_url) {
    // Baixar imagem
    const imgResponse = await fetch(image_url);
    imageData = await imgResponse.buffer();
  } else if (image_path) {
    const { readFileSync } = await import('fs');
    imageData = readFileSync(image_path);
  }

  const base64Image = imageData.toString('base64');

  const payload = {
    prompt,
    image: `data:image/png;base64,${base64Image}`,
    width,
    height,
    duration,
    fps,
    seed,
  };

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    'User-Agent': 'SamuelAI/1.0',
  };

  const response = await fetch(`https://api.cog.ai/v1/models/${model}/predictions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na API do Cog: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  if (data.id) {
    return {
      success: true,
      job_id: data.id,
      status: data.status || 'pending',
      message: 'Geração de vídeo a partir de imagem iniciada.',
    };
  }

  return {
    success: true,
    video_url: data.video || data.url,
    output: data.output,
  };
}

async function listCogModels(apiKey) {
  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'User-Agent': 'SamuelAI/1.0',
  };

  const response = await fetch('https://api.cog.ai/v1/models', {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    return {
      error: 'Não foi possível listar modelos do Cog',
      status: response.status,
    };
  }

  const data = await response.json();

  return {
    success: true,
    models: data.models || data || [],
    count: data.models?.length || data.length || 0,
  };
}

async function checkCogStatus(jobId, apiKey) {
  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'User-Agent': 'SamuelAI/1.0',
  };

  const response = await fetch(`https://api.cog.ai/v1/predictions/${jobId}`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    return {
      error: 'Não foi possível verificar status',
      status: response.status,
    };
  }

  const data = await response.json();

  return {
    success: true,
    job_id: jobId,
    status: data.status,
    progress: data.progress,
    video_url: data.video || data.url || data.output?.[0],
    output: data.output,
    completed: data.status === 'succeeded',
    failed: data.status === 'failed',
  };
}

// ============= Replicate Implementation =============

async function generateWithReplicate(params, apiKey) {
  const { prompt, negative_prompt, duration, width, height, fps, model, seed, output_path } = params;

  const payload = {
    input: {
      prompt,
      width,
      height,
      num_inference_steps: Math.floor(duration * 10),
      seed,
    },
  };

  if (negative_prompt) {
    payload.input.negative_prompt = negative_prompt;
  }

  const response = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Token ${apiKey}`,
      'User-Agent': 'SamuelAI/1.0',
    },
    body: JSON.stringify({
      ...payload,
      version: 'latest',
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na API do Replicate: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    job_id: data.id,
    status: data.status,
    urls: data.urls,
    message: 'Geração iniciada no Replicate. Use action: "check_status" para verificar.',
  };
}

async function generateFromImageWithReplicate(params, apiKey) {
  const { prompt, image_url, image_path, duration, width, height, fps, model, seed, output_path } = params;

  let imageData;
  if (image_url) {
    const imgResponse = await fetch(image_url);
    imageData = await imgResponse.buffer();
  } else if (image_path) {
    const { readFileSync } = await import('fs');
    imageData = readFileSync(image_path);
  }

  const base64Image = imageData.toString('base64');

  const payload = {
    input: {
      prompt,
      image: `data:image/png;base64,${base64Image}`,
      width,
      height,
      num_inference_steps: Math.floor(duration * 10),
      seed,
    },
  };

  const response = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Token ${apiKey}`,
      'User-Agent': 'SamuelAI/1.0',
    },
    body: JSON.stringify({
      ...payload,
      version: 'latest',
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      error: `Erro na API do Replicate: ${response.status}`,
      details: errorText,
    };
  }

  const data = await response.json();

  return {
    success: true,
    job_id: data.id,
    status: data.status,
    urls: data.urls,
    message: 'Geração a partir de imagem iniciada no Replicate.',
  };
}

async function listReplicateModels(apiKey) {
  const response = await fetch('https://api.replicate.com/v1/models', {
    method: 'GET',
    headers: {
      'Authorization': `Token ${apiKey}`,
      'User-Agent': 'SamuelAI/1.0',
    },
  });

  if (!response.ok) {
    return {
      error: 'Não foi possível listar modelos do Replicate',
      status: response.status,
    };
  }

  const data = await response.json();

  return {
    success: true,
    models: data.results || data || [],
    count: data.results?.length || data.length || 0,
  };
}

async function checkReplicateStatus(jobId, apiKey) {
  const response = await fetch(`https://api.replicate.com/v1/predictions/${jobId}`, {
    method: 'GET',
    headers: {
      'Authorization': `Token ${apiKey}`,
      'User-Agent': 'SamuelAI/1.0',
    },
  });

  if (!response.ok) {
    return {
      error: 'Não foi possível verificar status',
      status: response.status,
    };
  }

  const data = await response.json();

  return {
    success: true,
    job_id: jobId,
    status: data.status,
    output: data.output,
    logs: data.logs,
    error: data.error,
    completed: data.status === 'succeeded',
    failed: data.status === 'failed' || data.error,
  };
}

// ============= Local Implementation =============

async function generateWithLocal(params) {
  const { prompt, output_path = 'output/longcat_video.mp4' } = params;

  // Verificar se o cog-longcat está instalado
  if (!existsSync('external/cog-longcat') && !existsSync('external/LongCat-Video')) {
    return {
      error: 'LongCat não está instalado localmente',
      instructions: '1. Clone o repositório: git clone https://github.com/lucataco/cog-longcat external/cog-longcat
2. Instale dependências: cd external/cog-longcat && pip install -r requirements.txt
3. Inicie o servidor local',
    };
  }

  // Executar via Python local
  const pythonProcess = spawn('python', [
    'external/cog-longcat/generate.py',
    '--prompt', prompt,
    '--output', output_path,
  ], {
    stdio: 'pipe',
  });

  let stdout = '';
  let stderr = '';

  pythonProcess.stdout.on('data', (data) => {
    stdout += data.toString();
  });

  pythonProcess.stderr.on('data', (data) => {
    stderr += data.toString();
  });

  await new Promise((resolve) => {
    pythonProcess.on('close', resolve);
  });

  if (stderr && !stderr.includes('WARNING')) {
    return {
      error: `Erro ao executar localmente: ${stderr}`,
    };
  }

  return {
    success: true,
    message: 'Vídeo gerado localmente!',
    output_path,
    stdout,
  };
}

/**
 * Retorna instruções com base no provedor
 */
function getInstructions(provider) {
  const instructions = {
    cog: '1. Obtenha sua chave API em https://cog.ai/api-keys
2. Adicione ao .env: COG_API_KEY=sua_chave_aqui',
    replicate: '1. Obtenha sua chave API em https://replicate.com/account
2. Adicione ao .env: REPLICATE_API_TOKEN=sua_chave_aqui',
    local: '1. Instale o cog-longcat localmente
2. Execute o servidor local',
  };

  return instructions[provider] || instructions.cog;
}

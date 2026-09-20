import assert from 'node:assert/strict';
import {
  AgnesApiError,
  createAgnesVideo,
  generateAgnesImage,
  getAgnesConfig,
  getAgnesVideo,
  isAgnesConfigured,
} from '../src/media/providers/agnes.js';
import gerarImagem from '../src/tools/native/gerar_imagem.js';
import gerarVideo from '../src/tools/native/gerar_video.js';
import { executeTool } from '../src/tools/executor.js';
import { getToolRisk, validateToolArgs } from '../src/tools/catalog.js';
import { getMode } from '../src/system/operationModes.js';

const env = {
  AGNES_ENABLED: 'true',
  AGNES_API_KEY: 'teste-nao-real',
  AGNES_BASE_URL: 'https://apihub.agnes-ai.com/v1',
  AGNES_IMAGE_MODEL: 'agnes-image-2.1-flash',
  AGNES_VIDEO_MODEL: 'agnes-video-v2.0',
  AGNES_TIMEOUT_MS: '5000',
};

assert.equal(getAgnesConfig(env).baseUrl, 'https://apihub.agnes-ai.com');
assert.equal(isAgnesConfigured(env), true);
assert.equal(isAgnesConfigured({ AGNES_ENABLED: 'false', AGNES_API_KEY: 'x' }), false);

await assert.rejects(
  () => generateAgnesImage({ prompt: 'teste' }, { env: { AGNES_ENABLED: 'false' } }),
  error => error instanceof AgnesApiError && error.code === 'disabled',
);

const calls = [];
const fetchImage = async (url, init) => {
  calls.push({ url, init });
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      created: 1780000000,
      data: [{ url: 'https://storage.example/imagem.png' }],
    }),
  };
};

const image = await generateAgnesImage({
  prompt: 'Produto em um estúdio azul',
  size: '2K',
  ratio: '16:9',
  image: 'https://assets.example/referencia.png',
}, { env, fetchImpl: fetchImage });

assert.equal(image.imageUrl, 'https://storage.example/imagem.png');
assert.equal(image.provider, 'agnes');
assert.equal(calls[0].url, 'https://apihub.agnes-ai.com/v1/images/generations');
const imageBody = JSON.parse(calls[0].init.body);
assert.equal(imageBody.model, 'agnes-image-2.1-flash');
assert.equal(imageBody.extra_body.response_format, 'url');
assert.deepEqual(imageBody.extra_body.image, ['https://assets.example/referencia.png']);
assert.equal('response_format' in imageBody, false);

await assert.rejects(
  () => generateAgnesImage({ prompt: 'teste', image: 'http://127.0.0.1/privada.png' }, { env, fetchImpl: fetchImage }),
  error => error instanceof AgnesApiError && error.code === 'invalid_image',
);

let videoCreateBody;
const videoCreated = await createAgnesVideo({
  prompt: 'Câmera se aproxima lentamente do produto',
  numFrames: 121,
  frameRate: 24,
}, {
  env,
  fetchImpl: async (url, init) => {
    assert.equal(url, 'https://apihub.agnes-ai.com/v1/videos');
    videoCreateBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        id: 'task_abc', task_id: 'task_abc', video_id: 'video_abc', status: 'queued', progress: 0,
      }),
    };
  },
});
assert.equal(videoCreated.videoId, 'video_abc');
assert.equal(videoCreateBody.model, 'agnes-video-v2.0');
assert.equal(videoCreateBody.num_frames, 121);

await assert.rejects(
  () => createAgnesVideo({ prompt: 'teste', numFrames: 120 }, { env, fetchImpl: fetchImage }),
  error => error instanceof AgnesApiError && error.code === 'invalid_video_parameter',
);

const completed = await getAgnesVideo('video_abc', {
  env,
  fetchImpl: async (url, init) => {
    assert.equal(url, 'https://apihub.agnes-ai.com/agnesapi?video_id=video_abc');
    assert.equal(init.method, 'GET');
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        video_id: 'video_abc', status: 'completed', progress: 100,
        url: 'https://outputs.example/video.mp4', seconds: '5.0', size: '1280x768',
      }),
    };
  },
});
assert.equal(completed.videoUrl, 'https://outputs.example/video.mp4');
assert.equal(completed.status, 'completed');

// Cascata free (2026-09-18): sem Pollinations. Sem motor configurado (nem
// FreeLLMAPI nem Cloudflare), 'alternativo' devolve erro com orientação clara.
const fallback = await gerarImagem.execute({ descricao: 'Um robô azul', provedor: 'alternativo' });
assert.equal(fallback.error, true);
assert.match(fallback.message, /Nenhum motor de imagem disponível/i);
assert.equal(validateToolArgs(gerarImagem, { descricao: 'teste', qualidade: '2K' }).ok, true);
assert.equal(validateToolArgs(gerarVideo, { acao: 'criar', duracao: 7 }).ok, false);
assert.equal(getToolRisk('gerar_imagem', {}), 'sensitive');
assert.equal(getToolRisk('gerar_video', {}), 'sensitive');
assert.ok(getMode('canal_dark').allowedTools.includes('gerar_video'));

// Nota: a tool gerar_video lê o .env REAL (npm test carrega --env-file=.env).
// Com Agnes configurada, chamar execute criaria um job REAL na conta do usuário
// (ou consumiria cota/429). Teste de unidade NUNCA deve tocar a API real —
// por isso só exercitamos o caminho 'desabilitada' quando ela está de fato off.
if (process.env.AGNES_ENABLED === 'true' && process.env.AGNES_API_KEY) {
  console.log('skip: Agnes real configurada — sem chamada de API em teste de unidade');
} else {
  const disabledVideo = await gerarVideo.execute({ acao: 'criar', descricao: 'teste' });
  assert.equal(disabledVideo.error, true);
  assert.match(disabledVideo.message, /não está ativada|chave|motor/i);
}

let attempts = 0;
const onceOnlyTool = {
  name: 'externa_sem_retry',
  maxRetries: 1,
  parameters: { type: 'object', properties: {}, required: [] },
  async execute() { attempts++; throw new Error('falha externa'); },
};
const onceResult = await executeTool('externa_sem_retry', {}, [onceOnlyTool]);
assert.equal(attempts, 1, 'operações externas não idempotentes não podem ser repetidas');
assert.match(onceResult.error, /após 1 tentativa:/);

console.log('Sprint 1 Agnes media OK');

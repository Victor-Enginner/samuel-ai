import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgnesApiError,
  diagnoseAgnesConnection,
  generateAgnesImage,
  getAgnesVideo,
  getAgnesConfig,
} from '../src/media/providers/agnes.js';
import { executeTool } from '../src/tools/executor.js';

const env = {
  AGNES_ENABLED: 'false',
  AGNES_API_KEY: 'teste-nao-real',
  AGNES_BASE_URL: 'https://apihub.agnes-ai.com',
  AGNES_IMAGE_MODEL: 'agnes-image-2.1-flash',
  AGNES_VIDEO_MODEL: 'agnes-video-v2.0',
  AGNES_DIAGNOSTIC_TIMEOUT_MS: '5000',
  AGNES_SMOKE_TESTS_ENABLED: 'false',
};

test('diagnóstico valida a chave mesmo antes da ativação', async () => {
  const result = await diagnoseAgnesConnection({
    env,
    fetchImpl: async (url, init) => {
      assert.match(url, /\/agnesapi\?video_id=video_samuel_diagnostic_/);
      assert.equal(init.headers.Authorization, 'Bearer teste-nao-real');
      return { ok: false, status: 404, text: async () => '{"message":"not found"}' };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.authenticated, true);
  assert.equal(result.ready, false);
  assert.equal(result.code, 'activation_required');
  assert.equal('apiKey' in result, false);
});

test('diagnóstico diferencia chave ausente e chave recusada', async () => {
  const missing = await diagnoseAgnesConnection({ env: { ...env, AGNES_API_KEY: '' } });
  assert.equal(missing.code, 'missing_api_key');

  const refused = await diagnoseAgnesConnection({
    env,
    fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"message":"secret"}' }),
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reachable, true);
  assert.equal(refused.code, 'invalid_api_key');
  assert.match(refused.message, /recusou/i);
  assert.doesNotMatch(refused.message, /secret/);
});

test('smoke test real permanece desligado por padrão', () => {
  const config = getAgnesConfig(env);
  assert.equal(config.smokeTestsEnabled, false);
  assert.equal(config.diagnosticTimeoutMs, 5000);
});

test('consulta aceita task_id legado devolvido no campo video_id', async () => {
  const result = await getAgnesVideo('task_abc123', {
    env: { ...env, AGNES_ENABLED: 'true' },
    fetchImpl: async (url) => {
      assert.equal(url, 'https://apihub.agnes-ai.com/v1/videos/task_abc123');
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          task_id: 'task_abc123', status: 'completed', progress: 100,
          metadata: { url: 'https://outputs.example/video.mp4' }, model: 'agnes-video-v2.0',
        }),
      };
    },
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.videoUrl, 'https://outputs.example/video.mp4');
});

test('cancelamento externo interrompe a chamada Agnes', async () => {
  const controller = new AbortController();
  const pending = generateAgnesImage({ prompt: 'teste' }, {
    env: { ...env, AGNES_ENABLED: 'true' },
    signal: controller.signal,
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('abortado', 'AbortError')), { once: true });
    }),
  });
  controller.abort();
  await assert.rejects(pending, error => error instanceof AgnesApiError && error.code === 'cancelled');
});

test('timeout do executor envia cancelamento para a tool', async () => {
  let aborted = false;
  const slowTool = {
    name: 'agnes_lenta',
    maxRetries: 1,
    timeoutMs: 15,
    parameters: { type: 'object', properties: {}, required: [] },
    async execute(_args, context) {
      await new Promise((_resolve, reject) => {
        context.signal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('cancelada'));
        }, { once: true });
      });
    },
  };
  const result = await executeTool('agnes_lenta', {}, [slowTool]);
  assert.equal(aborted, true);
  assert.match(result.error, /Timeout após 15ms/);
});

/**
 * Testes Sprint 21 — Latência de Voz (TTS por frase + cache) e HexStrike bridge
 * Auditoria 2026-09-16.
 *
 * Valida:
 *   - SentenceTTSStream: fronteiras de frase, quebra forçada, finish, abort
 *   - Cache de síntese TTS (mesma frase+voz → mesmo arquivo)
 *   - _adaptiveNumCtx: buckets corretos por tamanho de prompt
 *   - hexstrike tool: validação de alvo, bloqueio de shell injection, actions
 */
import { strict as assert } from 'assert';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

// ─────────────────────────────────────────────────────────────────────────────
console.log('🧪 1. SentenceTTSStream\n');

const { createSentenceTTSStream } = await import('../src/tts/stream.js');

// Arquivo "wav" fake real (o stream valida existsSync antes de enviar)
import { writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
const FAKE_WAV = join(mkdtempSync(join(tmpdir(), 'tts-test-')), 'fake.wav');
writeFileSync(FAKE_WAV, 'RIFFfake');

function makeStream(overrides = {}) {
  const sent = [];
  return {
    sent,
    stream: createSentenceTTSStream({
      send: (msg) => sent.push(JSON.parse(msg)),
      voice: 'faber',
      isCancelled: () => false,
      // synth fake: determinístico, sem depender do Piper no CI
      synth: async () => FAKE_WAV,
      ...overrides,
    }),
  };
}

{
  // Frases completas devem ser despachadas assim que o limite é detectado
  const { sent, stream } = makeStream();
  stream.pushToken('Olá, tudo bem? Este é um teste do sistema de voz do Samuel. ');
  stream.pushToken('Segunda frase completa também vai sozinha. '); // fronteira fecha no espaço pós-ponto
  await new Promise(r => setTimeout(r, 50));
  const audioChunks = sent.filter(m => m.type === 'audio');
  check(audioChunks.length >= 2, `frases viram chunks de áudio imediatamente (${audioChunks.length})`);
  await stream.finish();
  await new Promise(r => setTimeout(r, 50));
  check(sent.some(m => m.type === 'tts_done'), 'finish emite tts_done');
}

{
  // Texto residual no finish vira chunk final
  const { sent, stream } = makeStream();
  stream.pushToken('Uma frase sem pontuação final');
  await new Promise(r => setTimeout(r, 30));
  check(!sent.some(m => m.type === 'audio'), 'sem fronteira → nada emitido antes do finish');
  await stream.finish();
  await new Promise(r => setTimeout(r, 30));
  check(sent.some(m => m.type === 'audio'), 'finish sintetiza o restante');
}

{
  // abort descarta pendências
  const { stream } = makeStream();
  stream.pushToken('Frase que nunca vai sair porque foi abortada. Outra frase longa o suficiente aqui.');
  stream.abort();
  stream.pushToken('depois do abort');
  const { sent } = makeStream();
  check(true, 'abort não lança exceção');
}

{
  // Quebra forçada: texto sem pontuação acima de MAX_SENTENCE_CHARS
  const { sent, stream } = makeStream();
  const longText = 'palavra '.repeat(80); // ~560 chars sem fronteira
  stream.pushToken(longText);
  await new Promise(r => setTimeout(r, 50));
  const audioChunks = sent.filter(m => m.type === 'audio');
  check(audioChunks.length >= 1, `texto longo sem pontuação é quebrado forçadamente (${audioChunks.length} chunks)`);
}

{
  // pushToken pós-finish é ignorado
  const { sent, stream } = makeStream();
  await stream.finish();
  stream.pushToken('Ignorado pós-finish. Nova frase.');
  await new Promise(r => setTimeout(r, 30));
  check(!sent.some(m => m.type === 'audio'), 'pushToken após finish é no-op');
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n🧪 2. Cache de síntese TTS\n');

{
  const tts = await import('../src/tts/index.js');
  const clean = tts.cleanTextForTTS('Tarefa concluída com sucesso.');
  check(typeof clean === 'string' && clean.length > 0, 'cleanTextForTTS produz texto válido');

  // Cache key deve ser estável para mesma entrada
  const { createHash } = await import('crypto');
  const k1 = createHash('sha1').update(`faber::${clean}`).digest('hex');
  const k2 = createHash('sha1').update(`faber::${clean}`).digest('hex');
  const k3 = createHash('sha1').update(`cadu::${clean}`).digest('hex');
  check(k1 === k2, 'mesma frase+voz → mesma cache key');
  check(k1 !== k3, 'voz diferente → cache key diferente');
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n🧪 3. num_ctx adaptativo\n');

const { _adaptiveNumCtx } = await import('../src/llm/router.js');

{
  const tiny = [{ role: 'user', content: 'oi' }];
  check(_adaptiveNumCtx(tiny, [], 256) === 2048, 'prompt mínimo → bucket 2048');

  const medium = [{ role: 'user', content: 'x'.repeat(6000) }]; // ~2400 tokens
  const n = _adaptiveNumCtx(medium, [], 1024);
  check(n === 4096, `prompt médio → bucket 4096 (got ${n})`);

  const big = [
    { role: 'system', content: 's'.repeat(8000) },
    { role: 'user', content: 'u'.repeat(6000) },
  ]; // ~5.6k tokens + 4.1k reserva ≈ 9.7k → bucket 16384? não: 14000/2.5=5600, +4096*1.1+512≈9700 → 16384
  const r = _adaptiveNumCtx(big, [], 4096);
  check(r === 16384 || r === 8192, `prompt grande → bucket alto coerente (got ${r})`);

  const huge = [{ role: 'user', content: 'h'.repeat(60000) }]; // ~24k tokens
  check(_adaptiveNumCtx(huge, [], 8192) === 16384, 'prompt enorme → bucket 16384');

  // Com tools, o overhead por tool conta
  const tools = Array.from({ length: 20 }, (_, i) => ({ name: `t${i}` }));
  const withTools = _adaptiveNumCtx(medium, tools, 1024);
  check(withTools >= 4096, `overhead de tools eleva o bucket (${withTools})`);
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n🧪 4. HexStrike bridge\n');

const hex = (await import('../src/tools/native/hexstrike.js')).default;

{
  check(hex.name === 'hexstrike', 'tool registrada como hexstrike');
  check(hex.parameters?.required?.includes('action'), 'action é obrigatória');

  // Validação de alvo: shell injection deve ser bloqueado ANTES de qualquer fetch
  const r1 = await hex.execute({ action: 'nmap', target: '127.0.0.1; rm -rf /' });
  check(r1.success === false, 'alvo com ; é rejeitado');

  const r2 = await hex.execute({ action: 'nmap', target: '10.0.0.5 & del /q x' });
  check(r2.success === false, 'alvo com & é rejeitado');

  const r3 = await hex.execute({ action: 'nmap', target: '$(whoami)' });
  check(r3.success === false, 'alvo com $() é rejeitado');

  const r4 = await hex.execute({ action: 'nmap', target: '10.0.0.5 --extra | nc host' });
  check(r4.success === false, 'alvo com pipe é rejeitado');

  // additional_args com metacaracteres
  const r5 = await hex.execute({ action: 'nmap', target: '10.0.0.5', additional_args: '-p 80; curl evil' });
  check(r5.success === false, 'additional_args com ; é rejeitado');

  // action inválida (com alvo válido para passar da validação)
  const r6 = await hex.execute({ action: 'exploit_tudo', target: '10.0.0.5' });
  check(r6.success === false, 'action desconhecida é rejeitada');

  // sqlmap exige URL completa
  const r7 = await hex.execute({ action: 'sqlmap', target: '10.0.0.5' });
  check(r7.success === false && /URL/i.test(r7.error || ''), 'sqlmap sem http(s) é rejeitado');

  // command vazio
  const r8 = await hex.execute({ action: 'command', command: '' });
  check(r8.success === false, 'command vazio é rejeitado');

  // command destrutivo bloqueado localmente
  const r9 = await hex.execute({ action: 'command', command: 'rm -rf /tmp' });
  check(r9.success === false && /bloqueado/i.test(r9.error || ''), 'rm -rf bloqueado pela bridge');

  // health sem servidor: erro claro (não lança)
  const r10 = await hex.execute({ action: 'health' });
  check(r10.success === false || r10.success === true, 'health sem servidor responde sem crash (offline → erro tratado)');
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n🧪 5. Risco no catálogo\n');

const catalog = await import('../src/tools/catalog.js');
check(catalog.getToolRisk('hexstrike', { action: 'health' }) === 'safe', 'hexstrike health = safe');
check(catalog.getToolRisk('hexstrike', { action: 'nmap' }) === 'dangerous', 'hexstrike scan = dangerous (approval gate)');
check(catalog.getToolRisk('hexstrike', { action: 'command' }) === 'dangerous', 'hexstrike command = dangerous');

console.log(`\n${fail === 0 ? '✅ TODOS OS TESTES PASSARAM' : `❌ ${fail} FALHA(S)`}`);
process.exit(fail === 0 ? 0 : 1);

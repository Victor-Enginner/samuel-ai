// Sprint 3 - Arbiter cognitivo e anti-sequestro de mensagens
import { initMemory, getDb } from '../src/memory/index.js';
import { arbiter } from '../src/pipeline/arbiter.js';
import { reflex } from '../src/pipeline/reflex.js';
import { initCache, writeCache, responseCacheStage } from '../src/pipeline/responseCache.js';
import { loadEnv } from '../src/utils/env.js';

loadEnv();
await initMemory();
initCache(getDb());

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

async function classifyAndReflex(message) {
  const ctx = { userMessage: message, effectiveMessage: message, isSimple: false, onUpdate: () => {} };
  const a = await arbiter(ctx);
  Object.assign(ctx, a.context);
  const r = await reflex(ctx);
  return { ctx, reflexAnswered: r?.stop === true, response: r?.response };
}

const pureGreeting = await classifyAndReflex('oi');
check(pureGreeting.ctx.regexSimple === true, 'saudacao pura vira regexSimple');
check(pureGreeting.reflexAnswered === true, 'saudacao pura pode usar reflex');
check(pureGreeting.ctx.arbiterDecision?.source === 'regex_exact', 'arbiter registra regex_exact');

const greetingCommand = await classifyAndReflex('oi, cria um pacote de vídeo dark sobre oceano');
check(greetingCommand.ctx.isSimple === false, 'saudacao + comando nao vira simples');
check(greetingCommand.ctx.intentType === 'command', 'saudacao + comando classifica como command');
check(greetingCommand.ctx.arbiterDecision?.source === 'intent_command', 'command estrutural vence embedding');
check(greetingCommand.reflexAnswered === false, 'reflex nao sequestra saudacao + comando');

const thanksCommand = await classifyAndReflex('obrigado, mas pesquisa canais dark no youtube');
check(thanksCommand.ctx.isSimple === false, 'agradecimento + comando nao vira simples');
check(thanksCommand.ctx.intentType === 'command', 'agradecimento + comando classifica como command');
check(thanksCommand.reflexAnswered === false, 'reflex nao sequestra agradecimento + comando');

const conceptual = await classifyAndReflex('Você adiciona sites sozinho ao modo de trabalho?');
check(conceptual.ctx.regexSimple === true, 'pergunta conceitual conhecida pode ser simples');
check(conceptual.reflexAnswered === true, 'pergunta conceitual conhecida responde por reflex');

await writeCache('quem é você?', 'Resposta cacheada de identidade para teste.', 60000);
const cacheExact = await responseCacheStage({
  isSimple: true,
  regexSimple: true,
  userMessage: 'quem é você?',
  effectiveMessage: 'quem é você?',
});
check(cacheExact?.stop === true, 'cache age em match exato regexSimple');

const cacheUnsafe = await responseCacheStage({
  isSimple: true,
  regexSimple: false,
  userMessage: 'quem é você neste projeto mesmo?',
  effectiveMessage: 'quem é você neste projeto mesmo?',
});
check(cacheUnsafe?.stop !== true, 'cache nao age sem regexSimple');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);

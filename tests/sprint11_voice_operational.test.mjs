// Sprint 11 - voz operacional
import {
  buildVoiceStatus,
  createVoiceRunState,
  voiceForEvent,
} from '../src/system/voiceControl.js';

let fail = 0;
const check = (ok, desc) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${desc}`);
  if (!ok) fail++;
};

const env = {
  TTS_VOICE: 'faber',
  TTS_VOICE_ALERT: 'jeff',
  TTS_VOICE_ERROR: 'edresson',
  TTS_VOICE_EXECUTION: 'cadu',
  WAKEWORD_ENABLED: 'true',
};

check(voiceForEvent('normal', null, env) === 'faber', 'voz normal usa TTS_VOICE');
check(voiceForEvent('alert', null, env) === 'jeff', 'alerta usa TTS_VOICE_ALERT');
check(voiceForEvent('error', null, env) === 'edresson', 'erro usa TTS_VOICE_ERROR');
check(voiceForEvent('execution', null, env) === 'cadu', 'execucao usa TTS_VOICE_EXECUTION');
check(voiceForEvent('normal', 'jarvis', {}) === 'jarvis', 'fallback vence quando env nao tem voz');
check(voiceForEvent('normal', 'cadu', env) === 'cadu', 'escolha explicita do usuario vence env TTS_VOICE');
check(voiceForEvent('normal', null, {}) === 'faber', 'faber e fallback final');

const status = buildVoiceStatus({ wakeWordRunning: true, env });
check(status.wakeWord.running === true, 'status reporta wake word rodando');
check(status.wakeWord.enabledByEnv === true, 'status reporta wake word habilitada no env');
check(status.bargeIn === true, 'status reporta barge-in ativo');
check(status.voices.execution === 'cadu', 'status inclui voz de execucao');

const cancellations = [];
const state = createVoiceRunState({ onCancel: reason => cancellations.push(reason) });
const run = state.startRun();
check(state.isCancelled() === false, 'run inicia sem cancelamento');
check(state.cancel('barge_in') === true, 'barge-in cancela run ativo');
check(run.cancelled === true, 'run fica marcado como cancelado');
check(run.signal?.aborted === true, 'barge-in aborta a requisicao ativa');
check(cancellations.at(-1) === 'barge_in', 'callback recebe motivo do cancelamento');
check(state.cancel('barge_in') === false, 'cancelamento repetido nao duplica evento');

const speechRun = { cancelled: false };
state.clearRun();
state.setActiveSpeech(speechRun);
check(state.cancel('voice_input') === true, 'entrada de voz cancela fala ativa');
check(speechRun.cancelled === true, 'fala ativa fica marcada como cancelada');
check(cancellations.at(-1) === 'voice_input', 'callback recebe motivo da fala cancelada');

console.log(fail === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${fail} FALHAS`);
process.exit(fail === 0 ? 0 : 1);

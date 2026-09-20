/**
 * voiceInput — "ouvir" o usuário. Dois motores, mesma UX (escolha em `store.stt`):
 *
 *  A) Web Speech API (Chrome/Edge): transcrição parcial ao vivo, latência mínima. ATENÇÃO à privacidade:
 *     o Chrome envia o áudio aos servidores do Google para transcrever (não é local).
 *  B) Whisper no servidor (`stt_start`): 100% local; os estados chegam por WS (stt_listening/stt_result)
 *     e o resultado é enviado como chat pelo samuelSocket. Grava pelo microfone do PC onde o Samuel roda.
 *
 * Em AMBOS abrimos o microfone via getUserMedia SÓ para alimentar o AnalyserNode (o pulso do peito segue a
 * sua voz) e o fechamos ao terminar. Se a permissão for negada, o holograma ainda funciona (sem nível do mic).
 *
 * Tudo que acontece vira uma linha no painel RACIOCÍNIO (diagnóstico): dá para ver onde a cadeia quebra.
 */
import { audioEngine } from '../audio/audioEngine.ts';
import { samuel, useSamuelStore } from '../state/SamuelState.ts';
import { bargeIn, cancelServerStt, requestServerStt, sendChat } from './samuelSocket.ts';

// lib.dom não tem os tipos da Web Speech API; só o que usamos:
interface SpeechAlt {
  transcript: string;
}
interface SpeechResult {
  isFinal: boolean;
  0: SpeechAlt;
}
interface SpeechEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

export const hasBrowserStt = !!Ctor;

// Rota B não tem onend local: quando `listening` cai (stt_result/stt_cancelled/TTL), o mic é solto aqui.
useSamuelStore.subscribe((s, prev) => {
  if (prev.signals.listening && !s.signals.listening) audioEngine.stopMic();
});

let rec: Recognition | null = null;
let usingServer = false;

/** Mensagens claras para os erros do reconhecimento (o código cru "not-allowed" não ajuda ninguém). */
const ERR_HINT: Record<string, string> = {
  'not-allowed': 'permissão do microfone negada — clique no cadeado da barra de endereço e permita o microfone',
  'service-not-allowed': 'o navegador bloqueou o serviço de voz — permita o microfone para este site',
  'audio-capture': 'nenhum microfone encontrado/capturando — confira o dispositivo de entrada do Windows',
  network: 'sem acesso ao serviço de voz do navegador (precisa de internet) — tente o motor WHISPER (local)',
  'language-not-supported': 'idioma pt-BR não suportado por este navegador',
};

function cleanup(): void {
  audioEngine.stopMic();
  samuel().setSignal('listening', false);
  rec = null;
  usingServer = false;
}

export function isListening(): boolean {
  return samuel().signals.listening;
}

export async function startListening(): Promise<void> {
  const s = samuel();
  if (s.signals.listening) return;
  audioEngine.ensure(); // precisa de gesto do usuário: este clique é o gesto
  if (s.signals.speaking || s.signals.thinking) bargeIn('user_started_talking');

  try {
    await audioEngine.startMic();
    s.log('info', 'microfone aberto — a barra de nível deve mexer quando você falar');
  } catch (err) {
    const name = (err as Error).name;
    const hint = name === 'NotAllowedError' ? ERR_HINT['not-allowed'] : name === 'NotFoundError' ? ERR_HINT['audio-capture'] : name;
    s.log('warn', `microfone indisponível: ${hint}`);
  }

  const engine = s.stt === 'whisper' || !Ctor ? 'whisper' : 'browser';
  if (engine === 'whisper') {
    usingServer = true;
    s.log('info', 'motor de voz: Whisper local (servidor)');
    if (!requestServerStt()) {
      s.log('warn', 'offline — não foi possível iniciar o Whisper');
      cleanup();
    }
    return; // stt_listening / stt_result chegam pelo WS
  }

  s.log('info', 'motor de voz: navegador (Web Speech · áudio vai ao Google)');
  const r = new Ctor!();
  rec = r;
  r.lang = 'pt-BR';
  r.interimResults = true;
  r.continuous = false;
  r.onstart = () => samuel().log('info', 'reconhecimento iniciado — pode falar');
  r.onspeechstart = () => samuel().log('info', 'fala detectada');
  let heardInterim = false;
  r.onresult = (e) => {
    let text = '';
    let final = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      if (e.results[i].isFinal) final = true;
    }
    if (!heardInterim) {
      heardInterim = true;
      samuel().log('step', 'transcrevendo…');
    }
    samuel().setTranscript(text);
    if (final && text.trim()) {
      samuel().log('info', `transcrição final: "${text.trim().slice(0, 80)}"`);
      r.onend = null;
      cleanup();
      sendChat(text, 'voice');
    }
  };
  r.onerror = (e) => {
    if (e.error === 'aborted') return;
    samuel().log('warn', e.error === 'no-speech' ? 'não ouvi nada — fale mais perto do microfone' : `reconhecimento de voz: ${ERR_HINT[e.error] ?? e.error}`);
  };
  r.onend = () => {
    if (!heardInterim) samuel().log('warn', 'reconhecimento terminou sem transcrição');
    cleanup();
  };
  samuel().setTranscript('');
  samuel().setSignal('listening', true);
  try {
    r.start();
  } catch (err) {
    samuel().log('error', `não consegui iniciar o reconhecimento: ${(err as Error).message}`);
    cleanup();
  }
}

export function stopListening(): void {
  if (usingServer) cancelServerStt();
  if (rec) {
    rec.onend = null;
    rec.abort();
  }
  cleanup();
}

export async function toggleListening(): Promise<void> {
  if (samuel().signals.listening) stopListening();
  else await startListening();
}

/**
 * Samuel AI — Frontend Cyberpunk
 * HTTPS detection + Mic Calibrator + TTS Neural
 */

// ─── Estado ───────────────────────────────────────────
const state = {
  ws: null, connected: false, thinking: false,
  recording: false, recognition: null, thinkingEl: null,
  theme:      localStorage.getItem('theme')      || 'cyberpunk',
  ttsEnabled: localStorage.getItem('ttsEnabled') !== 'false',
  micDevice:  parseInt(localStorage.getItem('micDevice') || '-1'),
  vadThreshold: parseFloat(localStorage.getItem('vadThreshold') || '0.01'),
  micSens:    parseFloat(localStorage.getItem('micSens') || '1.0'),   // ganho do microfone (0.5–3.0×)
  autoSend:   localStorage.getItem('autoSend') === 'true',            // envio automático após silêncio
  autoSendMs: parseInt(localStorage.getItem('autoSendMs') || '2000'), // duração do silêncio (ms)
  calibrated: localStorage.getItem('micCalibrated') === 'true',
  voice:      localStorage.getItem('voice') || 'faber',
  sessionId:  localStorage.getItem('samuelSessionId') || makeSessionId(),
  mode:       'chat',
  // Sessão de voz DUPLEX contínua (viva.js): ouve enquanto o Samuel fala,
  // envia por fim de turno (VAD) e interrompe por voz (barge-in real).
  duplexMode: localStorage.getItem('duplexMode') === 'true',
};

// ─── Sessão de voz duplex (VAD + barge-in) ────────────
let _duplex = null;

async function initDuplex() {
  if (_duplex) return _duplex;
  if (!window.SamuelDuplex) { addNotice('⚠ Módulo de voz duplex não carregou.'); return null; }
  try {
    _duplex = window.SamuelDuplex.create({
      ws: state.ws,
      turnEndMs: parseInt(localStorage.getItem('duplexTurnEndMs') || '700', 10),
      closeDelayMs: parseInt(localStorage.getItem('duplexCloseDelayMs') || '350', 10),
      micSens: state.micSens,
    });

    // Turno fechado pelo VAD → mesmo caminho do sendMessage (UI + fila + WS)
    _duplex.on('turn', ({ text }) => {
      _voiceMetrics.turns++;
      window.VoiceMode?.updateVoiceMetrics?.();
      addMessage('user', text);
      hideWelcome();
      setGenerating(true);
    });

    _duplex.on('barge_in', () => {
      window.SFX?.interrupt?.();
      window.dispatchEvent(new Event('samuel-barge-in')); // pulso visual no Voice Mode
      _voiceMetrics.bargeIns++;
      window.VoiceMode?.updateVoiceMetrics?.();
      if (window.VoiceMode?.isOpen()) {
        window.VoiceMode.setHint('Interrompi — pode falar, estou ouvindo.');
        window.VoiceMode.setState('listening');
      }
    });

    _duplex.on('transcript', (text) => {
      if (window.VoiceMode?.isOpen()) window.VoiceMode.setTranscript(text, { live: true });
      else if (state.recording || _duplex?.enabled) {
        voiceTranscript.textContent = text;
      }
    });

    _duplex.on('state', (s) => {
      if (!window.VoiceMode?.isOpen()) return;
      if (s === 'listening')      { window.VoiceMode.setState('listening'); window.VoiceMode.setHint('Ouvindo... pode falar.'); }
      else if (s === 'thinking')  window.VoiceMode.setState('thinking');
      else if (s === 'speaking')  window.VoiceMode.setState('speaking');
    });

    _duplex.on('error', (err) => {
      console.warn('[Duplex]', err);
    });

    return _duplex;
  } catch (e) {
    console.error('[Duplex] init:', e);
    addNotice(`⚠ Voz duplex: ${e.message}`);
    return null;
  }
}

async function startDuplex() {
  const d = await initDuplex();
  if (!d) return false;
  try {
    d.setWebSocket(state.ws);
    await d.start();
    addNotice('🎙️ Voz contínua ativa — fale a qualquer momento. Fale por cima para interromper.');
    window.SFX?.confirm?.();
    return true;
  } catch (e) {
    const msg = e.message === 'SEM_SECURE_CONTEXT'
      ? 'Acesse via <strong>HTTPS</strong> (https://localhost:5443) para a voz contínua.'
      : e.message === 'SEM_SPEECH_RECOGNITION'
        ? 'Use Chrome ou Edge para a voz contínua.'
        : `Voz duplex: ${e.message}`;
    addNotice(`⚠ ${msg}`);
    return false;
  }
}

function stopDuplex(silent = false) {
  _duplex?.stop();
  if (!silent) addNotice('Voz contínua desativada.');
}

// Estado do assistente falando → duplex libera/evita barge-in automático
function _notifyDuplexSpeaking(active) {
  _duplex?.setAssistantSpeaking(!!active);
}
window.__samuelSessionId = state.sessionId;
window.__samuelVoice = state.voice;

// ─── Métricas de voz (TTFA e turnos) ──────────────────
// Painel exibido no Voice Mode: latência até o 1º áudio, turnos, barge-ins.
const _voiceMetrics = { ttfa: [], firstToken: 0, turns: 0, bargeIns: 0, lastUpdate: 0 };
window.__voiceMetrics = _voiceMetrics; // painel do Voice Mode lê daqui

function _pushTTFA(ms) {
  _voiceMetrics.ttfa.push(ms);
  if (_voiceMetrics.ttfa.length > 20) _voiceMetrics.ttfa.shift(); // últimas 20
  _voiceMetrics.lastUpdate = Date.now();
  window.VoiceMode?.updateVoiceMetrics?.();
}

setInterval(() => {
  // Reflete stats do duplex (turnos/barge-ins) para o painel
  if (_duplex?.stats) {
    _voiceMetrics.turns = _duplex.stats.turns;
    _voiceMetrics.bargeIns = _duplex.stats.bargeIns;
  }
}, 1000);

async function exchangeAccessCode(code) {
  if (!code) return false;
  try {
    const response = await fetch('/api/auth/bootstrap', {
      method: 'POST',
      headers: { 'X-Samuel-Token': code },
      credentials: 'same-origin',
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function bootstrapSecurity() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const accessCode = hash.get('access_token') || hash.get('token');
  if (accessCode) {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    if (await exchangeAccessCode(accessCode)) return true;
  }

  try {
    const status = await fetch('/api/auth/status', { credentials: 'same-origin' });
    if (status.ok) return true;
  } catch { /* solicita o código abaixo */ }

  const typed = window.prompt('Digite o código de acesso exibido ao iniciar o Samuel:');
  if (!typed) return false;
  return exchangeAccessCode(typed.trim());
}

function makeSessionId() {
  return `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Salva uma ou mais preferências no servidor (SQLite) e no localStorage */
async function saveSetting(key, value) {
  localStorage.setItem(key, value);
  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: String(value) }),
    });
  } catch { /* silencioso — localStorage é o fallback */ }
}

/** Carrega preferências do servidor e aplica na UI */
async function loadSettings() {
  try {
    const s = await fetch('/api/settings').then(r => r.json());

    // Voz
    const activeVoice = s.voice || localStorage.getItem('voice') || 'faber';
    state.voice = activeVoice;
    localStorage.setItem('voice', activeVoice);
    if (typeof updateVoiceDisplay === 'function') {
      updateVoiceDisplay(activeVoice);
    } else {
      document.querySelectorAll('.voice-card').forEach(c => c.classList.toggle('selected', (c.dataset.voice || '').toLowerCase() === activeVoice.toLowerCase()));
    }

    // Tema
    if (s.theme) {
      state.theme = s.theme;
      localStorage.setItem('theme', s.theme);
      document.body.setAttribute('data-theme', s.theme);
      document.querySelectorAll('.theme-pill').forEach(b =>
        b.classList.toggle('active', b.dataset.theme === s.theme));
    }

    // TTS toggle
    if (s.ttsEnabled !== undefined) {
      state.ttsEnabled = s.ttsEnabled === 'true';
      localStorage.setItem('ttsEnabled', s.ttsEnabled);
      const tog = $('ttsToggle');
      if (tog) tog.checked = state.ttsEnabled;
    }

    // Microfone
    if (s.micDevice !== undefined) {
      state.micDevice = parseInt(s.micDevice);
      localStorage.setItem('micDevice', s.micDevice);
    }

    // Auto-envio por silêncio (voz)
    if (s.autoSend !== undefined) {
      state.autoSend = s.autoSend === 'true';
      localStorage.setItem('autoSend', String(state.autoSend));
      const asToggle = $('autoSendToggle');
      if (asToggle) asToggle.checked = state.autoSend;
    }

    // Sessão de voz duplex contínua (VAD + barge-in por voz)
    if (s.duplexMode !== undefined) {
      state.duplexMode = s.duplexMode === 'true';
      localStorage.setItem('duplexMode', String(state.duplexMode));
      const dToggle = $('duplexToggle');
      if (dToggle) dToggle.checked = state.duplexMode;
    }

    // Sensibilidade do microfone (ganho aplicado no orb via GainNode)
    if (s.micSens !== undefined) {
      const v = parseFloat(s.micSens);
      if (Number.isFinite(v) && v >= 0.5 && v <= 3) {
        state.micSens = v;
        localStorage.setItem('micSens', String(v));
        window.micGainValue = v;
        const sl = $('micSensSlider'), lbl = $('micSensValue');
        if (sl) sl.value = String(v);
        if (lbl) lbl.textContent = `${v.toFixed(1)}×`;
      }
    }
    // Sessões fixadas (pins) — sincroniza com o servidor
    if (s.pinnedSessions !== undefined) {
      try {
        const arr = JSON.parse(s.pinnedSessions);
        if (Array.isArray(arr)) {
          _pinnedSessions = new Set(arr);
          localStorage.setItem('pinnedSessions', JSON.stringify(arr));
        }
      } catch { /* valor inválido — mantém localStorage */ }
    }

    // Visibilidade da barra rápida
    if (s.quickBarVisible !== undefined) {
      const visible = s.quickBarVisible !== 'false';
      localStorage.setItem('quickBarVisible', String(visible));
      const qb = $('quickBar');
      if (qb) qb.dataset.visible = String(visible);
      const qbt = $('quickBarToggle');
      if (qbt) qbt.checked = visible;
    }
  } catch { /* usa localStorage como fallback */ }
}

// ─── DOM ──────────────────────────────────────────────
const $ = id => document.getElementById(id);
const chatBox          = $('chatBox');
const messageInput     = $('messageInput');
const sendBtn          = $('sendBtn');
const statusDot        = $('statusDot');
const statusText       = $('statusText');
const logoCore         = $('logoCore');
const voiceBar         = $('voiceBar');
const voiceLabel       = $('voiceLabel');
const voiceTranscript  = $('voiceTranscript');
const voiceCancel      = $('voiceCancel');
const sidebarToggle    = $('sidebarToggle');
const sidebar          = $('sidebar');
const welcomeScreen    = $('welcomeScreen');
const httpsAlert       = $('httpsAlert');
const httpsLink        = $('httpsLink');
const statProto        = $('statProto');

// ─── HTTPS check ─────────────────────────────────────
const IS_LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const IS_HTTPS = location.protocol === 'https:' || IS_LOCAL;
if (!IS_HTTPS) {
  statProto.textContent = 'HTTP';
  statProto.style.color = 'var(--cy-orange)';
  // Mostra alerta na welcome screen
  if (httpsAlert) {
    httpsAlert.style.display = 'flex';
    const httpsUrl = `https://${location.hostname}:5443`;
    if (httpsLink) {
      httpsLink.href = httpsUrl;
      httpsLink.textContent = httpsUrl;
      httpsLink.onclick = (e) => { e.preventDefault(); window.location.href = httpsUrl; };
    }
  }
} else {
  statProto.textContent = location.protocol === 'https:' ? 'HTTPS' : 'LOCAL';
  statProto.style.color = 'var(--cy-green)';
}

// ─── Tema ─────────────────────────────────────────────
document.body.setAttribute('data-theme', state.theme);
document.querySelectorAll('.theme-pill').forEach(btn => {
  if (btn.dataset.theme === state.theme) btn.classList.add('active');
  btn.addEventListener('click', () => {
    state.theme = btn.dataset.theme;
    document.body.setAttribute('data-theme', state.theme);
    document.querySelectorAll('.theme-pill').forEach(b =>
      b.classList.toggle('active', b.dataset.theme === state.theme));
    saveSetting('theme', state.theme);
  });
});

// ─── TTS toggle ───────────────────────────────────────
const ttsToggle = $('ttsToggle');
if (ttsToggle) {
  ttsToggle.checked = state.ttsEnabled;
  ttsToggle.addEventListener('change', () => {
    state.ttsEnabled = ttsToggle.checked;
    saveSetting('ttsEnabled', state.ttsEnabled);
  });
}

// ─── Microfone: auto-envio + sensibilidade ────────────
const autoSendToggle = $('autoSendToggle');
if (autoSendToggle) {
  autoSendToggle.checked = state.autoSend;
  autoSendToggle.addEventListener('change', () => {
    state.autoSend = autoSendToggle.checked;
    saveSetting('autoSend', state.autoSend);
    addNotice(state.autoSend
      ? '🎙️ Auto-envio <b>ativado</b> — a fala é enviada sozinha após o silêncio.'
      : '🎙️ Auto-envio <b>desativado</b> — revise e tecle <b>Enter</b> para enviar.');
  });
}

const micSensSlider = $('micSensSlider');
if (micSensSlider) {
  const lbl = $('micSensValue');
  micSensSlider.value = String(state.micSens);
  if (lbl) lbl.textContent = `${state.micSens.toFixed(1)}×`;
  // input: aplica em tempo real (orb + detecção); change: persiste
  micSensSlider.addEventListener('input', () => {
    state.micSens = parseFloat(micSensSlider.value) || 1.0;
    if (lbl) lbl.textContent = `${state.micSens.toFixed(1)}×`;
    window.micGainValue = state.micSens;
    try {
      const g = window.VoiceMode?.getMicGain?.();
      if (g) g.gain.value = state.micSens;
    } catch { /* ok */ }
  });
  micSensSlider.addEventListener('change', () => saveSetting('micSens', state.micSens));
}

// ─── Modo karaoke (Voice Mode) ────────────────────────
const karaokeToggle = $('karaokeToggle');
if (karaokeToggle) {
  karaokeToggle.checked = localStorage.getItem('karaoke') !== 'false';
  karaokeToggle.addEventListener('change', () => saveSetting('karaoke', karaokeToggle.checked));
}

// ─── Barra de ferramentas rápidas ─────────────────────
const quickBar = $('quickBar');
if (quickBar) {
  quickBar.dataset.visible = String(localStorage.getItem('quickBarVisible') !== 'false');
  quickBar.querySelectorAll('.quickbar-btn[data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => sendMessage(btn.dataset.cmd));
  });
  $('quickBarVoice')?.addEventListener('click', () => window.VoiceMode?.open());
  $('quickBarHide')?.addEventListener('click', () => {
    quickBar.dataset.visible = 'false';
    saveSetting('quickBarVisible', 'false');
  });

  // Drag-and-drop via Pointer Events (mouse + toque)
  const drag = $('quickBarDrag');
  if (drag) {
    let dragging = false, dx = 0, dy = 0;
    drag.addEventListener('pointerdown', (e) => {
      dragging = true;
      try { drag.setPointerCapture(e.pointerId); } catch { /* ok */ }
      const r = quickBar.getBoundingClientRect();
      dx = e.clientX - r.left;
      dy = e.clientY - r.top;
      quickBar.style.left = r.left + 'px';
      quickBar.style.top = r.top + 'px';
      quickBar.style.bottom = 'auto';
      quickBar.style.transform = 'none';
    });
    drag.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      quickBar.style.left = Utils.clamp(e.clientX - dx, 4, window.innerWidth - quickBar.offsetWidth - 4) + 'px';
      quickBar.style.top = Utils.clamp(e.clientY - dy, 4, window.innerHeight - quickBar.offsetHeight - 4) + 'px';
    });
    drag.addEventListener('pointerup', () => { dragging = false; });
    drag.addEventListener('pointercancel', () => { dragging = false; });
  }
}

const quickBarToggle = $('quickBarToggle');
if (quickBarToggle) {
  quickBarToggle.checked = localStorage.getItem('quickBarVisible') !== 'false';
  quickBarToggle.addEventListener('change', () => {
    const visible = quickBarToggle.checked;
    localStorage.setItem('quickBarVisible', String(visible));
    if (quickBar) quickBar.dataset.visible = String(visible);
    saveSetting('quickBarVisible', visible);
  });
}

// ─── Onboarding (primeira visita) ─────────────────────
(function initOnboarding() {
  const overlay = $('onboardingOverlay');
  if (!overlay || localStorage.getItem('onboardingDone') === 'true') return;
  overlay.hidden = false;

  let step = 0;
  const slides = overlay.querySelectorAll('.onboarding-slide');
  const total = slides.length;
  const stepEl = $('obStep');
  const dots = $('obDots')?.children;
  const next = $('obNext');

  const show = (i) => {
    step = i;
    slides.forEach(s => s.classList.toggle('active', Number(s.dataset.slide) === i));
    if (stepEl) stepEl.textContent = `${i + 1} / ${total}`;
    if (dots) [...dots].forEach((d, j) => d.classList.toggle('active', j === i));
    if (next) next.textContent = i === total - 1 ? 'Começar 🚀' : 'Próximo →';
  };
  const finish = () => {
    overlay.hidden = true;
    localStorage.setItem('onboardingDone', 'true');
  };

  next?.addEventListener('click', () => (step >= total - 1 ? finish() : show(step + 1)));
  $('obSkip')?.addEventListener('click', finish);
})();

// ─── Carrega microfones ───────────────────────────────
async function loadMicDevices() {
  try {
    const data = await fetch('/api/mic/list').then(r => r.json());
    const sel  = $('micDeviceSelect');
    if (!sel || !data.mics) return;
    sel.innerHTML = '<option value="-1">Padrão do sistema</option>';
    data.mics.forEach(m => {
      const opt = document.createElement('option');
      opt.value       = m.id;
      opt.textContent = `[${m.id}] ${m.name}`;
      if (m.id === state.micDevice) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', () => {
      state.micDevice = parseInt(sel.value);
      saveSetting('micDevice', state.micDevice);
    });
    // Marca padrão
    if (state.micDevice === -1 && data.default !== undefined) {
      sel.querySelector(`option[value="${data.default}"]`)?.setAttribute('selected', true);
    }
  } catch { /* silencioso */ }
}
function updateClock() {
  const now = new Date();
  const dateEl = $('clockDate');
  const timeEl = $('clockTime');
  if (dateEl) dateEl.textContent = now.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
  if (timeEl) timeEl.textContent = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

async function updateOllamaChip() {
  const dot = $('ollamaDot');
  const model = $('ollamaModel');
  const chip = $('ollamaChip');
  if (!dot || !model) return;
  try {
    const [s, stats] = await Promise.all([
      fetch('/api/ollama/status').then(r => r.json()).catch(() => ({})),
      fetch('/api/providers').then(r => r.json()).catch(() => ({})),
    ]);
    dot.style.background = s.healthy ? 'var(--cy-green)' : 'var(--cy-orange)';
    const last = stats.lastResponse;
    if (last) {
      // Mostra AO VIVO o modelo que acabou de responder (groq, llama3.1:8b, etc.)
      const name = String(last.model || last.provider).replace(/^.*\//, '');
      model.textContent = name.slice(0, 16);
      const ago = Math.round((Date.now() - last.ts) / 1000);
      if (chip) chip.title = `Respondeu agora: ${name} · perfil ${last.profile} · há ${ago}s`;
    } else {
      model.textContent = s.healthy ? (s.roles?.tools || 'ON') : 'OFF';
    }
  } catch {
    dot.style.background = '#555';
    model.textContent = 'ERR';
  }
}

async function updateModeChip() {
  const value = $('modeValue');
  const chip = $('modeChip');
  if (!value) return;
  try {
    const data = await fetch(`/api/modes?sessionId=${encodeURIComponent(state.sessionId)}`).then(r => r.json());
    state.mode = data.active?.id || 'chat';
    const label = (data.active?.label || state.mode).replace(/^Modo\s+/i, '').toUpperCase();
    value.textContent = label.slice(0, 12);
    if (chip) chip.title = `${data.active?.label || 'Modo'} — ${data.active?.description || ''}`;
  } catch {
    value.textContent = 'ERR';
  }
}

async function setOperationMode(mode) {
  try {
    await fetch(`/api/modes?sessionId=${encodeURIComponent(state.sessionId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mode ? { mode } : { acao: 'sair' }),
    });
    await updateModeChip();
    if (_activeTab === 'modes') loadModesPanel();
  } catch {
    addNotice('Não consegui alterar o modo agora.');
  }
}

// ─── WebSocket ────────────────────────────────────────
function getWSUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}?sessionId=${encodeURIComponent(state.sessionId)}`;
}

function connect() {
  state.ws = new WebSocket(getWSUrl());
  state.ws.onopen    = () => { state.connected = true;  setStatus('connected', 'ONLINE'); if (_duplex) _duplex.setWebSocket(state.ws); };
  state.ws.onclose   = () => { state.connected = false; setGenerating(false); setStatus('disconnected', 'OFFLINE'); setTimeout(connect, 3000); };
  state.ws.onmessage = (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (window.VoiceMode?.isOpen()) {
        if      (d.type === 'thinking')                              window.VoiceMode.setState('thinking');
        else if (d.type === 'response' || d.type === 'stream_token') window.VoiceMode.setState('speaking');
        else if (d.type === 'done')   setTimeout(() => window.VoiceMode?.setState('idle'), 1200);
        else if (d.type === 'error')  setTimeout(() => window.VoiceMode?.setState('idle'), 2500);
        else if (d.type === 'stt_loading')   { window.VoiceMode.setState('thinking');  window.VoiceMode.setTranscript('Carregando Whisper...'); }
        else if (d.type === 'stt_listening') { window.VoiceMode.setState('listening'); window.VoiceMode.setTranscript('Ouvindo... fale agora'); }
        else if (d.type === 'stt_result')    { window.VoiceMode.setState('thinking');  window.VoiceMode.setTranscript(d.text || ''); }
        else if (d.type === 'stt_cancelled') { window.VoiceMode.setState('idle');      window.VoiceMode.setTranscript(''); }
      }
      handleMsg(d);
    } catch (e) { console.error(e); }
  };
}

// Cor do fundo de estrelas reage ao ciclo (verde ouvindo, roxo processando, laranja respondendo)
let _bgIdleTimer = null;
function bgState(s) {
  window.cellsBg?.setState(s);
  clearTimeout(_bgIdleTimer);
  if (s === 'speaking')  _bgIdleTimer = setTimeout(() => window.cellsBg?.setState('idle'), 4000);
  if (s === 'thinking')  _bgIdleTimer = setTimeout(() => window.cellsBg?.setState('idle'), 60000);
  if (s === 'listening') _bgIdleTimer = setTimeout(() => window.cellsBg?.setState('idle'), 30000);
}

function handleMsg(data) {
  switch (data.type) {
    case 'navigate': {
      // Comando "modo holograma" / "voltar ao chat": só rotas internas conhecidas (nunca uma URL vinda da rede).
      if (['/', '/holo.html'].includes(data.to)) setTimeout(() => { location.href = data.to; }, 700);
      break;
    }
    case 'welcome':
      if (data.sessionId) {
        state.sessionId = data.sessionId;
        localStorage.setItem('samuelSessionId', data.sessionId);
        window.__samuelSessionId = state.sessionId;
        updateModeChip();
      }
      break;
    case 'thinking':
      setGenerating(true);
      setStatus('thinking', 'PROCESSANDO');
      logoCore.classList.add('thinking');
      showThinking('ANALISANDO...');
      bgState('thinking');   // fundo → roxo
      break;
    case 'update':
      updateThinking(data.message || 'EXECUTANDO...');
      break;
    case 'media_progress':
      showMediaProgress(data);
      break;
    case 'router_status':
      if (!data.sessionId || data.sessionId === state.sessionId) {
        showThinking(data.message || 'ESCOLHENDO A MELHOR OPÇÃO...');
        updateThinking(data.message || 'ESCOLHENDO A MELHOR OPÇÃO...');
      }
      break;
    case 'stt_loading':
      voiceLabel.textContent = 'WHISPER: BAIXANDO MODELO...';
      voiceTranscript.textContent = '(primeira vez — aguarde ~30s)';
      break;
    case 'stt_listening':
      voiceLabel.textContent = 'WHISPER: OUVINDO...';
      voiceTranscript.textContent = '';
      $('whisperBtn')?.classList.add('recording');
      bgState('listening'); // fundo → verde
      break;
    case 'stt_result':
      _whisperActive = false;
      $('whisperBtn')?.classList.remove('recording');
      voiceBar.classList.remove('active');
      if (data.success && data.text) {
        voiceTranscript.textContent = data.text;
        window.cellsBg?.setState('idle');
        // Auto-envio ativado: despacha direto (com confirmação sonora)
        if (state.autoSend) {
          window.SFX?.confirm?.();
          sendMessage(data.text);
          return;
        }
        // Sem auto-envio: você revisa e tecla ENTER (chat ou modo imersivo)
        if (window.VoiceMode?.isOpen()) {
          // Modo imersivo: usa SÓ o orb (não polui o campo do chat)
          window._vmPendingText = data.text;
          window.VoiceMode?.setState('idle');
          window.VoiceMode?.setTranscript(`"${data.text}" — tecle ENTER para enviar`);
        } else {
          // Chat: preenche o campo pra você revisar e teclar Enter
          messageInput.value = data.text;
          autoResize();
          messageInput.focus();
          addNotice('🎙️ Texto reconhecido — revise e tecle <b>Enter</b> para enviar.');
        }
      } else {
        addNotice(`⚠ Whisper: ${data.error || 'Nada reconhecido.'}`);
      }
      break;
    case 'stt_cancelled':
      _whisperActive = false;
      $('whisperBtn')?.classList.remove('recording');
      voiceBar.classList.remove('active');
      break;
    case 'generation_cancelled':
      removeThinking();
      clearMediaProgress();
      logoCore.classList.remove('thinking');
      setGenerating(false);
      setStatus('connected', 'ONLINE');
      bgState('idle');
      break;
    case 'wakeword':
      stopCurrentAudio();
      if (window.VoiceMode?.isOpen()) {
        window.VoiceMode.setState('listening');
        window.VoiceMode.setTranscript('Samuel acordou. Pode falar.');
      } else {
        addNotice('Wake word detectada. Pode falar pelo microfone.');
      }
      break;
    case 'voice_metrics':
      // Telemetria server-side: TTFA + 1º token deste turno
      if (data.ttfaMs) _pushTTFA(data.ttfaMs);
      if (data.firstTokenMs) _voiceMetrics.firstToken = data.firstTokenMs;
      break;
    case 'stream_token':
      removeThinking();
      appendStreamToken(data.token);
      // Modo karaoke: resposta aparece palavra por palavra no transcript do orb
      if (window.VoiceMode?.isOpen() && (localStorage.getItem('karaoke') !== 'false')) {
        window.VoiceMode.setState('speaking');
        window.VoiceMode.appendKaraokeToken(data.token);
      }
      bgState('speaking');   // fundo → laranja
      break;
    case 'response':
      removeThinking();
      clearMediaProgress();
      setGenerating(false);
      logoCore.classList.remove('thinking');
      setStatus('connected', 'ONLINE');
      if (window.VoiceMode?.isOpen()) window.VoiceMode.finalizeKaraoke();
      if (_streamingEl) {
        finalizeStreamingMessage(data.toolsUsed, data.media);
      } else {
        addMessage('ai', data.message, data.toolsUsed, data.media);
        bgState('speaking');
      }
      updateOllamaChip(); // atualiza o chip do modelo na hora (quem respondeu)
      break;
    case 'audio':
      if (state.ttsEnabled) playAudioBase64(data.data, data.mime);
      bgState('speaking');   // fundo → laranja enquanto fala
      break;
    case 'error':
      removeThinking();
      clearMediaProgress();
      setGenerating(false);
      logoCore.classList.remove('thinking');
      setStatus('connected', 'ONLINE');
      addMessage('ai', `❌ ${data.message}`);
      break;
  }
}

// ─── TTS ──────────────────────────────────────────────
let _currentAudio = null;

// Fila de áudio — chunks TTS por frase tocam em sequência, sem interromper
// o anterior (o servidor agora envia vários chunks por resposta).
const _audioQueue = [];
let _playingAudio = false;

function enqueueAudio(base64, mime = 'audio/mpeg') {
  _audioQueue.push({ base64, mime });
  if (!_playingAudio) _playNextAudio();}

function _drainAudioQueue() {
  _playingAudio = false;
  _currentAudio = null;
  _notifyDuplexSpeaking(false); // fila vazia → duplex volta a ouvir sem barge-in
  if (_audioQueue.length > 0) {
    _playNextAudio();
  } else if (window.VoiceMode?.isOpen()) {
    window.VoiceMode.setState('idle');
    window.VoiceMode.setTranscript(_duplex?.active ? 'Ouvindo...' : 'Toque no microfone para falar');
    window.VoiceMode.setHint(_duplex?.active ? 'Voz contínua ativa — apenas fale.' : 'Clique no microfone ou tecle Enter quando quiser falar novamente');
  }
}

function _playNextAudio() {
  const next = _audioQueue.shift();
  if (!next) { _drainAudioQueue(); return; }
  _playingAudio = true;
  _playAudioBlob(next.base64, next.mime);
}

function _playAudioBlob(base64, mime = 'audio/mpeg') {
  try {
    window.VoiceMode?.unlockAudio?.();
    const bytes  = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const blob   = new Blob([bytes], { type: mime });
    const url    = URL.createObjectURL(blob);
    const audio  = new Audio(url);
    audio.volume = 1.0;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      _playNextAudio(); // toca o próximo chunk da fila (ou libera a fila)
    };
    audio.onerror = () => { URL.revokeObjectURL(url); _playNextAudio(); };
    _currentAudio = audio;
    _notifyDuplexSpeaking(true);   // falando → duplex monitora barge-in por voz
    if (window.VoiceMode?.isOpen()) {
      window.VoiceMode.connectAudioElement(audio);
      window.VoiceMode.setState('speaking');
    }
    audio.play().catch(e => {
      console.warn('[TTS] play:', e.message);
      if (e.name === 'NotAllowedError') {
        window.VoiceMode?.setTranscript('🔊 Toque na tela para ouvir a voz');
        addNotice('🔊 Clique na página para habilitar o áudio do navegador.');
      }
      _drainAudioQueue();
    });
  } catch (e) { console.warn('[TTS]', e.message); _drainAudioQueue(); }
}

// Compat: chamadas avulsas (testes de voz, alertas) passam pela fila também
function playAudioBase64(base64, mime = 'audio/mpeg') {
  enqueueAudio(base64, mime);
}

// ─── STT — Microfone ──────────────────────────────────
async function toggleMic() {
  if (state.recording) { stopRecording(); return; }
  const isSecure = window.isSecureContext || location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!isSecure) {
    addNotice('⚠ Para voz funcionar, acesse via <strong>HTTPS</strong>: <a href="https://localhost:5443" style="color:var(--cy-yellow)">https://localhost:5443</a>');
    return;
  }
  startRecording();
}

function startRecording() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { addNotice('⚠ Use Chrome ou Edge para reconhecimento de voz.'); return; }

  // Pede permissão primeiro se necessário
  navigator.mediaDevices?.getUserMedia({ audio: true }).then(stream => {
    stream.getTracks().forEach(t => t.stop());
    beginRecognition();
  }).catch(err => {
    if (err.name === 'NotAllowedError') {
      addNotice('❌ Microfone bloqueado. Clique no 🔒 na barra do Chrome → Microfone → Permitir → Recarregue.');
    } else {
      addNotice(`❌ Erro de microfone: ${err.message}`);
    }
  });
}

function beginRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new SR();
  recognition.lang             = 'pt-BR';
  recognition.continuous       = true;  // não corta na pausa — você clica no mic pra parar
  recognition.interimResults   = true;
  recognition.maxAlternatives  = 3;

  recognition.onstart = () => {
    state.recording   = true;
    state.recognition = recognition;
    $('micBtn').classList.add('recording');
    voiceBar.classList.add('active');
    voiceLabel.textContent = 'OUVINDO...';
    if (voiceTranscript) voiceTranscript.textContent = '';
    speechSynthesis.cancel();
  };

  recognition.onspeechstart = () => {
    voiceLabel.textContent = 'CAPTANDO FALA...';
  };

  let silenceTimer = null;
  let autoSent = false; // true quando o auto-envio já despachou a mensagem

  recognition.onresult = (ev) => {
    let final = '', interim = '';
    for (const r of ev.results) {
      if (r.isFinal) final += r[0].transcript;
      else interim += r[0].transcript;
    }
    // Texto ao vivo no chat: parciais aparecem com marcador, finais confirmados
    if (final) {
      messageInput.value = final.trim();
      voiceLabel.textContent = '✓ CONFIRMADO';
    } else if (interim) {
      messageInput.value = interim.trim();
      voiceLabel.textContent = 'CAPTANDO... *';
    }
    const text = messageInput.value.trim();
    if (!text) return;
    if (voiceTranscript) voiceTranscript.textContent = text;
    autoResize();

    // Auto-envio ativado: ~2s de silêncio enviam direto (sem revisão).
    // Sem auto-envio: pausa generosa (4,5s) apenas para encerrar a escuta.
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      try { recognition.stop(); } catch { /* ok */ }
      if (state.autoSend && state.connected && messageInput.value.trim()) {
        autoSent = true;
        window.SFX?.confirm?.();
        const toSend = messageInput.value.trim();
        messageInput.value = '';
        autoResize();
        sendMessage(toSend);
      }
    }, state.autoSend ? (state.autoSendMs > 0 ? state.autoSendMs : 2000) : 4500);
  };

  recognition.onend = () => {
    clearTimeout(silenceTimer);
    const text = messageInput.value.trim();
    stopRecording();
    if (autoSent) return; // já foi enviado automaticamente
    if (text) {
      messageInput.focus();
      window.cellsBg?.setState('idle');
      addNotice('🎙️ Fala capturada! Revise e tecle <b>Enter</b> para enviar ao Samuel.');
    } else {
      addNotice('Nada detectado — tente falar mais perto do microfone.');
    }
  };

  recognition.onerror = (ev) => {
    stopRecording();
    const msgs = {
      'not-allowed': '❌ Microfone bloqueado. Clique no 🔒 no navegador e permita.',
      'no-speech':   '⚠ Nenhuma fala detectada. Calibre o microfone.',
      'network':     '⚠ Erro no servidor de voz. Se o Chrome estiver com aviso de SSL não confiável, acesse via http://localhost:5070 para usar o microfone sem restrições.',
      'aborted':     null,
    };
    const msg = msgs[ev.error];
    if (msg) addNotice(msg);
  };

  recognition.start();
}

function stopRecording() {
  state.recording = false;
  $('micBtn').classList.remove('recording');
  voiceBar.classList.remove('active');
  try { state.recognition?.stop(); } catch { }
  state.recognition = null;
}

// ─── Calibrador de microfone ──────────────────────────
let calLiveInterval = null;
let calAudioContext = null;
let calAnalyser     = null;
let calMicStream    = null;

window.openCalibrator = function() {
  $('calibratorOverlay').classList.add('open');
  showCalStep(0);
};

window.startCalibration = async function(mode) {
  showCalStep(1);
  const titles = {
    palmas:  'Bata 2 palmas fortes!',
    fala:    'Fale uma frase em voz alta!',
    assobio: 'Dê um assobio audível!',
  };
  const descs = {
    palmas:  'Bata 2 palmas fortes e claras perto do microfone.',
    fala:    'Diga algo como: "Samuel, me ouve bem?"',
    assobio: 'Assobia por 2 segundos perto do microfone.',
  };
  $('calInstrTitle').textContent = titles[mode] || 'Faça um som agora!';
  $('calInstrDesc').textContent  = descs[mode]  || 'Faça um som agora.';

  // Inicia medidor ao vivo via Web Audio API
  await startLiveMeter();

  // Countdown 3 → 2 → 1 → AGORA!
  const phases   = ['3', '2', '1', 'AGORA!'];
  const phaseMsg = ['Prepare-se...', 'Prepare-se...', 'PREPARE-SE!', 'FAÇA O SOM!'];
  for (let i = 0; i < phases.length; i++) {
    $('calCountdown').textContent = phases[i];
    $('calPhase').textContent     = phaseMsg[i];
    if (phases[i] === 'AGORA!') $('calCountdown').style.color = 'var(--cy-pink)';
    await sleep(1000);
  }

  // Mede por 3 segundos
  $('calCountdown').textContent = '🎙';
  $('calPhase').textContent     = 'MEDINDO...';
  await sleep(500);

  // Para medidor ao vivo
  stopLiveMeter();

  // Chama backend para análise real
  $('calPhase').textContent = 'ANALISANDO...';
  const device = state.micDevice;
  try {
    const result = await fetch('/api/mic/calibrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ duration: 3, device }),
    }).then(r => r.json());

    // Salva configurações recomendadas
    if (result.vad_threshold) {
      state.vadThreshold = result.vad_threshold;
      localStorage.setItem('vadThreshold', result.vad_threshold);
    }
    if (result.ok) {
      state.calibrated = true;
      localStorage.setItem('micCalibrated', 'true');
    }

    showCalibrationResult(result);
  } catch (err) {
    showCalibrationResult({ ok: false, error: err.message, grade: 'ERRO', score: 0, issues: ['Não consegui conectar ao calibrador.'], suggestions: ['Verifique se o servidor está rodando.'] });
  }
};

async function startLiveMeter() {
  try {
    calMicStream   = await navigator.mediaDevices.getUserMedia({ audio: true });
    calAudioContext = new (window.AudioContext || window.webkitAudioContext)();
    const source   = calAudioContext.createMediaStreamSource(calMicStream);
    calAnalyser    = calAudioContext.createAnalyser();
    calAnalyser.fftSize = 256;
    source.connect(calAnalyser);

    const data = new Uint8Array(calAnalyser.frequencyBinCount);
    calLiveInterval = setInterval(() => {
      calAnalyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      const pct = Math.min(100, (avg / 128) * 200);
      const db  = Math.round(20 * Math.log10((avg / 128) + 0.001));
      const fill = $('calMeterFill');
      const val  = $('calMeterValue');
      if (fill) fill.style.width = pct + '%';
      if (val)  val.textContent  = db + ' dB';
    }, 80);
  } catch (err) {
    console.warn('[Calibrador]', err.message);
  }
}

function stopLiveMeter() {
  clearInterval(calLiveInterval);
  calLiveInterval = null;
  try { calMicStream?.getTracks().forEach(t => t.stop()); } catch { }
  try { calAudioContext?.close(); } catch { }
  calAudioContext = null;
  calAnalyser     = null;
  calMicStream    = null;
}

function showCalibrationResult(result) {
  showCalStep(2);

  const gradeColor = result.score >= 75 ? 'ok' : result.score >= 40 ? 'warn' : 'bad';
  const gradeEmoji = result.score >= 75 ? '✅' : result.score >= 40 ? '⚠️' : '❌';

  let html = `
    <div class="cal-grade-${gradeColor}" style="text-align:center;margin-bottom:12px">
      ${gradeEmoji} <strong>${result.grade || 'DESCONHECIDO'}</strong>
      <span style="font-size:0.8rem;color:var(--text-dim);margin-left:8px">score: ${result.score || 0}/100</span>
    </div>
  `;

  if (result.device_name) {
    html += `<div class="cal-metric"><span class="cal-metric-key">Dispositivo</span><span class="cal-metric-val">${result.device_name.slice(0,30)}</span></div>`;
  }
  if (result.signal) {
    html += `<div class="cal-metric"><span class="cal-metric-key">Nível RMS</span><span class="cal-metric-val">${result.signal.db_rms} dB</span></div>`;
    html += `<div class="cal-metric"><span class="cal-metric-key">Pico</span><span class="cal-metric-val">${result.signal.peak}</span></div>`;
  }
  if (result.noise) {
    html += `<div class="cal-metric"><span class="cal-metric-key">Ruído de fundo</span><span class="cal-metric-val">${result.noise.level}</span></div>`;
  }
  if (result.events_detected !== undefined) {
    html += `<div class="cal-metric"><span class="cal-metric-key">Eventos detectados</span><span class="cal-metric-val">${result.events_detected}</span></div>`;
  }
  if (result.sensitivity) {
    html += `<div class="cal-metric"><span class="cal-metric-key">Sensibilidade recomendada</span><span class="cal-metric-val">${result.sensitivity.toUpperCase()}</span></div>`;
  }

  if (result.issues?.length > 0 || result.suggestions?.length > 0) {
    html += `<div class="cal-issues">`;
    result.issues?.forEach(i => { html += `<div class="cal-issue">${i}</div>`; });
    result.suggestions?.forEach(s => { html += `<div class="cal-suggestion">${s}</div>`; });
    html += `</div>`;
  }

  if (result.error) {
    html += `<div class="cal-issue">${result.error}</div>`;
  }

  html += `<button class="cal-retry-btn" onclick="startCalibration('fala')">🔄 Calibrar novamente</button>`;

  $('calResult').innerHTML = html;
}

function showCalStep(n) {
  document.querySelectorAll('.cal-step').forEach((el, i) => {
    el.classList.toggle('active', i === n);
  });
  // Reset countdown color
  if (n === 1) $('calCountdown').style.color = 'var(--cy-blue)';
}

$('calibratorClose').addEventListener('click', () => {
  $('calibratorOverlay').classList.remove('open');
  stopLiveMeter();
});
$('calibratorOverlay').addEventListener('click', e => {
  if (e.target === $('calibratorOverlay')) {
    $('calibratorOverlay').classList.remove('open');
    stopLiveMeter();
  }
});

// ─── Enviar mensagem ──────────────────────────────────
// interruptSamuel() é top-level function → já vira window.interruptSamuel,
// e é assim que o módulo duplex (public/voice/duplex.js) a chama no barge-in.

function stopCurrentAudio() {
  _audioQueue.length = 0; // descarta chunks pendentes (barge-in)
  if (_currentAudio) {
    _currentAudio.pause();
    _currentAudio.currentTime = 0;
    _currentAudio = null;
  }
  _playingAudio = false;
  _notifyDuplexSpeaking(false); // fala cortada → duplex volta a ouvir
}

function interruptSamuel(reason = 'barge_in') {
  stopCurrentAudio();
  if (state.ws?.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'barge_in', reason, sessionId: state.sessionId }));
  }
}

function setGenerating(active) {
  state.thinking = !!active;
  if (!sendBtn) return;
  sendBtn.classList.toggle('cancel-mode', state.thinking);
  sendBtn.textContent = state.thinking ? '■' : '⏎';
  sendBtn.title = state.thinking ? 'Parar resposta' : 'Enviar [Enter]';
  sendBtn.setAttribute('aria-label', sendBtn.title);
}

function cancelGeneration() {
  if (!state.thinking || state.ws?.readyState !== WebSocket.OPEN) return;
  updateThinking('PARANDO...');
  sendBtn.title = 'Parando…';
  state.ws.send(JSON.stringify({ type: 'cancel_generation', sessionId: state.sessionId }));
}

function sendMessage(text) {
  const msg = (text !== undefined ? text : messageInput.value).trim();
  if (!msg || !state.connected || state.thinking) return;
  interruptSamuel('new_user_message'); // interrompe voz em andamento
  hideWelcome();
  addMessage('user', msg);
  if (text === undefined) { messageInput.value = ''; autoResize(); }
  const voice = state.voice || localStorage.getItem('voice') || 'faber';
  state.ws.send(JSON.stringify({ type: 'chat', message: msg, voice, sessionId: state.sessionId }));
  setGenerating(true);
}
window.sendQuick = (text) => sendMessage(text);

async function clearConversation() {
  if (state.thinking) return;
  const oldSessionId = state.sessionId;
  try {
    await fetch('/api/sessions/current', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: oldSessionId }),
    });
  } catch { /* o reset visual ainda acontece */ }

  state.sessionId = makeSessionId();
  localStorage.setItem('samuelSessionId', state.sessionId);
  setGenerating(false);
  removeThinking();
  stopCurrentAudio();
  chatBox.querySelectorAll('.message, .notice-bar, .thinking-row').forEach(el => el.remove());
  addNotice('Conversa limpa. Comecei uma nova sessão.');

  if (state.ws?.readyState === WebSocket.OPEN || state.ws?.readyState === WebSocket.CONNECTING) {
    state.ws.close();
  } else {
    connect();
  }
}

// ─── UI helpers ───────────────────────────────────────
function hideWelcome() {
  if (welcomeScreen?.parentNode) {
    welcomeScreen.style.transition = 'opacity 0.3s';
    welcomeScreen.style.opacity    = '0';
    setTimeout(() => welcomeScreen?.remove(), 300);
  }
}

function safeMediaUrl(value) {
  const raw = String(value || '');
  // Mídia servida pelo próprio Samuel (/media/:hash.ext) — sempre confiável.
  if (raw.startsWith('/media/')) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch { return null; }
}

function appendMedia(wrap, media = []) {
  const valid = Array.isArray(media)
    ? media.map(item => ({ ...item, url: safeMediaUrl(item?.url) })).filter(item => item.url && ['image', 'video'].includes(item.type))
    : [];
  if (!valid.length) return;

  const gallery = document.createElement('div');
  gallery.className = 'generated-media';
  valid.forEach(item => {
    const card = document.createElement('div');
    card.className = `generated-media-card ${item.type}`;
    let preview;
    if (item.type === 'video') {
      preview = document.createElement('video');
      preview.controls = true;
      preview.preload = 'metadata';
      preview.playsInline = true;
      preview.setAttribute('aria-label', 'Vídeo gerado pelo Samuel');
    } else {
      preview = document.createElement('img');
      preview.loading = 'lazy';
      preview.alt = 'Imagem gerada pelo Samuel';
      // Blur-reveal: imagem desfocada que ganha foco quando carrega — o mesmo
      // efeito dos grandes chats de IA.
      preview.classList.add('media-reveal');
      preview.addEventListener('load', () => preview.classList.add('loaded'), { once: true });
    }
    preview.src = item.url;
    // Lightbox: clique amplia a mídia sobre a tela inteira.
    preview.addEventListener('click', () => openLightbox(item.url, item.type));
    if (item.type === 'image') {
      preview.style.cursor = 'zoom-in';
    }
    const meta = document.createElement('div');
    meta.className = 'media-meta';
    const provider = document.createElement('span');
    provider.className = 'media-provider';
    provider.textContent = `◈ ${item.provider || 'samuel'}`;
    const open = document.createElement('a');
    open.href = item.url;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = item.type === 'video' ? 'Abrir vídeo ↗' : 'Abrir imagem ↗';
    meta.append(provider, open);
    card.append(preview, meta);
    gallery.appendChild(card);
  });
  wrap.appendChild(gallery);
}

// ─── Mídia em tempo real (media_progress) ─────────────────────
// Enquanto uma tool de mídia (gerar_imagem/gerar_video) trabalha, mostra um
// card com shimmer animado. Quando a resposta chega, o card vira a mídia real.
function clearMediaProgress() {
  chatBox.querySelectorAll('.media-progress').forEach(el => {
    const holder = el.closest('.message') || el;
    holder.remove();
  });
}

function showMediaProgress(data) {
  // Remove placeholder anterior do mesmo tool para não empilhar
  const existing = chatBox.querySelector(`.media-progress[data-tool="${data.tool}"]`);
  const text = String(data.message || 'Gerando mídia...').slice(0, 90);

  if (data.status === 'completed' || data.status === 'failed') {
    existing?.remove();
    return;
  }

  if (existing) {
    const label = existing.querySelector('.media-progress-label');
    if (label) label.textContent = text;
    return;
  }

  const isVideo = data.tool === 'gerar_video';
  const el = document.createElement('div');
  el.className = 'message ai';
  el.dataset.mediaProgress = '1';
  const wrap = document.createElement('div');
  wrap.className = 'generated-media';
  const card = document.createElement('div');
  card.className = `generated-media-card media-progress ${isVideo ? 'video' : 'image'}`;
  card.dataset.tool = data.tool || 'gerar_imagem';
  card.innerHTML = `
    <div class="media-skeleton ${isVideo ? 'video' : 'image'}">
      <div class="media-skeleton-shimmer"></div>
      <div class="media-skeleton-glow"></div>
      <div class="media-skeleton-icon">${isVideo ? '▶' : '🖼'}</div>
    </div>
    <div class="media-progress-bar"><div class="media-progress-fill"></div></div>
    <div class="media-meta">
      <span class="media-provider">◈ ${isVideo ? 'vídeo' : 'imagem'} · ${data.provider || 'samuel'}</span>
      <span class="media-progress-label">${text}</span>
    </div>
  `;
  wrap.appendChild(card);
  el.appendChild(wrap);
  chatBox.appendChild(el);
  scrollBottom();
}

// ─── Lightbox (visualizar mídia em tela cheia) ────────────────
let _lightboxEl = null;
function openLightbox(url, type) {
  closeLightbox();
  _lightboxEl = document.createElement('div');
  _lightboxEl.className = 'media-lightbox';
  _lightboxEl.innerHTML = `
    <button class="media-lightbox-close" aria-label="Fechar">✕</button>
    <div class="media-lightbox-content"></div>
  `;
  const content = _lightboxEl.querySelector('.media-lightbox-content');
  if (type === 'video') {
    const video = document.createElement('video');
    video.src = url;
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    content.appendChild(video);
  } else {
    const img = document.createElement('img');
    img.src = url;
    img.alt = 'Mídia gerada pelo Samuel';
    content.appendChild(img);
  }
  _lightboxEl.addEventListener('click', (ev) => {
    if (ev.target === _lightboxEl) closeLightbox();
  });
  _lightboxEl.querySelector('.media-lightbox-close').addEventListener('click', closeLightbox);
  document.body.appendChild(_lightboxEl);
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  _lightboxEl?.remove();
  _lightboxEl = null;
  document.body.style.overflow = '';
}
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeLightbox(); });

function addMessage(role, content, toolsUsed = [], media = []) {
  const wrap   = document.createElement('div');
  wrap.className = `message ${role}`;

  const header = document.createElement('div');
  header.className = 'message-header';
  header.innerHTML = `
    <span class="message-label">${role === 'user' ? '[ VOCÊ ]' : '[ SAMUEL ]'}</span>
    <span class="message-time">${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</span>
  `;

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  bubble.textContent = content;

  wrap.appendChild(header);
  wrap.appendChild(bubble);

  if (toolsUsed?.length > 0) {
    const tools = document.createElement('div');
    tools.className = 'tools-used';
    toolsUsed.forEach(t => {
      const tag = document.createElement('span');
      tag.className   = 'tool-tag';
      tag.textContent = `⚡ ${t}`;
      tools.appendChild(tag);
    });
    wrap.appendChild(tools);
  }

  appendMedia(wrap, media);

  chatBox.appendChild(wrap);
  scrollBottom(role === 'user'); // mensagem do usuário sempre rola pro fundo
}

function addNotice(html) {
  const el = document.createElement('div');
  el.className = 'notice-bar';
  el.innerHTML  = html;
  chatBox.appendChild(el);
  scrollBottom();
  setTimeout(() => el.remove(), 10000);
}

function showThinking(label) {
  if (state.thinkingEl) return;
  const el = document.createElement('div');
  el.className = 'thinking-row';
  el.innerHTML = `<div class="thinking-dots"><div class="thinking-dot"></div><div class="thinking-dot"></div><div class="thinking-dot"></div></div><span class="thinking-text" id="thinkingText">${label}</span>`;
  chatBox.appendChild(el);
  state.thinkingEl = el;
  scrollBottom();
}

function updateThinking(label) {
  const t = $('thinkingText');
  if (t) t.textContent = label.toUpperCase().slice(0, 40);
}

function removeThinking() {
  state.thinkingEl?.remove();
  state.thinkingEl = null;
}

function setStatus(type, text) {
  statusDot.className  = `status-dot ${type}`;
  statusText.textContent = text;
}

// ─── Auto-scroll inteligente ──────────────────────────
// Só acompanha o fundo se o usuário já estiver perto dele — não "pula" durante a leitura.
let _autoScroll = true;
const _nearBottom = () => chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 140;
const _scrollBottomBtn = $('scrollBottomBtn');
chatBox.addEventListener('scroll', Utils.throttle(() => {
  _autoScroll = _nearBottom();
  _scrollBottomBtn?.classList.toggle('visible', !_autoScroll);
}, 120));
_scrollBottomBtn?.addEventListener('click', () => {
  _autoScroll = true;
  chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: 'smooth' });
});
function scrollBottom(force = false) {
  if (!force && !_autoScroll && !_nearBottom()) return;
  chatBox.scrollTop = chatBox.scrollHeight;
}
function autoResize()   { messageInput.style.height = 'auto'; messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + 'px'; }
function sleep(ms)      { return new Promise(r => setTimeout(r, ms)); }

// ─── Streaming ────────────────────────────────────────
let _streamingEl     = null;
let _streamingBubble = null;

function ensureStreamingBubble() {
  if (_streamingBubble) return _streamingBubble;
  hideWelcome();
  _streamingEl = document.createElement('div');
  _streamingEl.className = 'message ai streaming';
  const header = document.createElement('div');
  header.className = 'message-header';
  header.innerHTML = `<span class="message-label">[ SAMUEL ]</span><span class="message-time">${new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</span>`;
  _streamingBubble = document.createElement('div');
  _streamingBubble.className = 'message-bubble stream-bubble';
  _streamingEl.appendChild(header);
  _streamingEl.appendChild(_streamingBubble);
  chatBox.appendChild(_streamingEl);
  scrollBottom();
  return _streamingBubble;
}

function appendStreamToken(token) {
  const bubble = ensureStreamingBubble();
  bubble.textContent += token;
  scrollBottom();
}

function finalizeStreamingMessage(toolsUsed = [], media = []) {
  if (!_streamingEl) return;
  _streamingEl.classList.remove('streaming');
  if (toolsUsed.length > 0) {
    const tools = document.createElement('div');
    tools.className = 'tools-used';
    toolsUsed.forEach(t => {
      const tag = document.createElement('span');
      tag.className   = 'tool-tag';
      tag.textContent = `⚡ ${t}`;
      tools.appendChild(tag);
    });
    _streamingEl.appendChild(tools);
  }
  appendMedia(_streamingEl, media);
  _streamingEl     = null;
  _streamingBubble = null;
}

// ─── Sidebar ──────────────────────────────────────────
let _activeTab = 'skills';

function toggleSidebar() {
  sidebar.classList.toggle('open');
  sidebarToggle.classList.toggle('active');
  if (sidebar.classList.contains('open')) loadActiveTab();
}

function loadActiveTab() {
  if (_activeTab === 'skills')  loadSkillsList();
  if (_activeTab === 'modes')   loadModesPanel();
  if (_activeTab === 'memory')  loadMemoryPanel();
}

// Tabs
document.querySelectorAll('.sidebar-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    _activeTab = btn.dataset.tab;
    document.querySelectorAll('.sidebar-tab').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.sidebar-panel').forEach(p => p.classList.remove('active'));
    $(`panel${btn.dataset.tab.charAt(0).toUpperCase() + btn.dataset.tab.slice(1)}`)?.classList.add('active');
    loadActiveTab();
  });
});

async function loadSkillsList() {
  const native = ['system_info','system_app_open','browser_open','browser_search','web_search','file_io','memory_op','skill_create','skill_list','skill_remove','python_skill'];
  let python = [];
  try {
    const data = await fetch('/api/skills').then(r => r.json());
    python = data.python || [];
  } catch {
    python = ['open_youtube','open_google','open_claude','open_vscode','open_spotify','screenshot','cpu_usage','ram_usage','port_scanner','firewall_status','network_connections','suspicious_processes','system_audit','check_dns'];
  }
  const security = python.filter(s => ['port_scanner','firewall_status','network_connections','suspicious_processes','system_audit','check_dns'].includes(s));
  const apps     = python.filter(s => s.startsWith('open_'));
  const rest     = python.filter(s => !security.includes(s) && !apps.includes(s));

  $('skillsList').innerHTML = `
    <div class="skill-group-label">NATIVAS (${native.length})</div>
    ${native.map(s=>`<div class="skill-item" onclick="sendQuick('usa a skill ${s}')">${s}</div>`).join('')}
    ${apps.length ? `<div class="skill-group-label" style="color:var(--cy-blue);margin-top:8px">APPS (${apps.length})</div>${apps.map(s=>`<div class="skill-item user-skill" onclick="sendQuick('${s.replace('open_','abre o ')}')">${s}</div>`).join('')}` : ''}
    ${rest.length ? `<div class="skill-group-label" style="color:var(--cy-blue);margin-top:8px">SISTEMA (${rest.length})</div>${rest.map(s=>`<div class="skill-item user-skill" onclick="sendQuick('executa ${s.replace(/_/g,' ')}')">${s}</div>`).join('')}` : ''}
    ${security.length ? `<div class="skill-group-label" style="color:var(--cy-pink);margin-top:8px">🔒 SEGURANÇA (${security.length})</div>${security.map(s=>`<div class="skill-item security-skill" onclick="sendQuick('executa ${s.replace(/_/g,' ')}')">${s}</div>`).join('')}` : ''}
  `;
}

// Busca de skills com debounce (evita filtrar a cada tecla)
$('skillsSearch')?.addEventListener('input', Utils.debounce((e) => {
  const q = e.target.value.toLowerCase().trim();
  document.querySelectorAll('#skillsList .skill-group-label, #skillsList .skill-item').forEach(el => {
    el.style.display = el.textContent.toLowerCase().includes(q) ? '' : 'none';
  });
}, 200));

async function loadModesPanel() {
  const list = $('modesList');
  if (!list) return;
  list.innerHTML = '<div class="skill-item">Carregando...</div>';
  try {
    const data = await fetch(`/api/modes?sessionId=${encodeURIComponent(state.sessionId)}`).then(r => r.json());
    const active = data.active?.id || 'chat';
    const modes = data.modes || [];
    list.innerHTML = `
      <div class="skill-group-label">ATIVO</div>
      <div class="mode-active-card">
        <span class="mode-active-name">${data.active?.label || active}</span>
        <span class="mode-active-desc">${data.active?.description || ''}</span>
      </div>
      <div class="skill-group-label" style="margin-top:8px">MODOS</div>
      ${modes.map(m => `
        <button class="mode-item ${m.id === active ? 'active' : ''}" onclick="window.setSamuelMode('${m.id}')">
          <span>${m.label}</span>
          <small>${m.description}</small>
        </button>
      `).join('')}
      <button class="mode-exit-btn" onclick="window.setSamuelMode(null)">VOLTAR AO CHAT NORMAL</button>
    `;
  } catch {
    list.innerHTML = '<div class="skill-item" style="color:var(--cy-orange)">Erro ao carregar modos.</div>';
  }
}

window.setSamuelMode = setOperationMode;

async function loadMemoryPanel() {
  $('memoryList').innerHTML = '<div class="skill-item">Carregando...</div>';
  try {
    const facts = await fetch('/api/memory/facts').then(r => r.json());
    if (!facts.length) {
      $('memoryList').innerHTML = '<div class="skill-item" style="color:var(--text-dim)">Nenhum fato aprendido ainda.</div>';
      return;
    }
    $('memoryList').innerHTML = facts.map(f => `
      <div class="memory-item">
        <span class="memory-key">${f.key}</span>
        <span class="memory-val">${String(f.value).slice(0, 80)}</span>
        <button class="memory-del" onclick="deleteFact('${f.key}')" title="Esquecer">✕</button>
      </div>`).join('');
  } catch {
    $('memoryList').innerHTML = '<div class="skill-item" style="color:var(--cy-orange)">Erro ao carregar memória.</div>';
  }
}

window.deleteFact = async function(key) {
  await fetch('/api/memory/facts', { method: 'DELETE', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ key }) });
  loadMemoryPanel();
};

$('memRefreshBtn')?.addEventListener('click', loadMemoryPanel);
$('modesRefreshBtn')?.addEventListener('click', loadModesPanel);
$('modeChip')?.addEventListener('click', () => {
  if (!sidebar.classList.contains('open')) sidebar.classList.add('open');
  sidebarToggle?.classList.add('active');
  document.querySelector('.sidebar-tab[data-tab="modes"]')?.click();
});

// ── Instalar Skill ─────────────────────────────────────
$('installBtn')?.addEventListener('click', async () => {
  const name = $('installName')?.value.trim();
  const code = $('installCode')?.value.trim();
  const status = $('installStatus');
  if (!name || !code) { status.textContent = '⚠ Preencha nome e código.'; status.className = 'install-status error'; return; }
  status.textContent = 'Instalando...'; status.className = 'install-status';
  try {
    const res  = await fetch('/api/skills/install', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name, code }) });
    const data = await res.json();
    if (data.ok) {
      status.textContent = `✓ Skill "${data.name}" instalada!`; status.className = 'install-status ok';
      $('installName').value = ''; $('installCode').value = '';
      loadSkillsList();
    } else {
      status.textContent = `✗ ${data.error}`; status.className = 'install-status error';
    }
  } catch (e) {
    status.textContent = `✗ ${e.message}`; status.className = 'install-status error';
  }
});

// ─── Modal settings ───────────────────────────────────
let _aiRefreshTimer = null;

const AI_SERVICE_NAMES = {
  groq: 'Groq', gemini: 'Gemini', mistral: 'Mistral', openai: 'OpenAI',
  openrouter: 'OpenRouter', huggingface: 'Hugging Face', ollama: 'Modelos locais',
  odysseus: 'Odysseus',
};
const AI_PROFILE_NAMES = {
  fast: 'Conversa rápida', simple: 'Conversa', tools: 'Comandos e ações',
  complex: 'Tarefas longas', reasoning: 'Análise profunda', code: 'Código', vision: 'Imagens e tela',
};

function aiServiceKey(name = '') {
  if (name.startsWith('groq')) return 'groq';
  if (name.startsWith('gemini')) return 'gemini';
  if (name.startsWith('or_')) return 'openrouter';
  if (name.startsWith('ollama')) return 'ollama';
  return name;
}

function aiServiceName(name) {
  const key = aiServiceKey(name);
  return AI_SERVICE_NAMES[key] || String(key || 'Serviço').replace(/[_-]+/g, ' ');
}

function compactNumber(value) {
  const number = Number(value) || 0;
  return new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(number);
}

function knownCost(value) {
  const number = Number(value) || 0;
  if (number === 0) return 'US$ 0,00';
  if (number < 0.01) return `US$ ${number.toFixed(4).replace('.', ',')}`;
  return `US$ ${number.toFixed(2).replace('.', ',')}`;
}

function safeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function setSettingsTab(tabName) {
  document.querySelectorAll('.settings-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabName));
  document.querySelectorAll('.settings-pane').forEach(pane => pane.classList.toggle('active', pane.id === `tab-${tabName}`));
  clearInterval(_aiRefreshTimer);
  _aiRefreshTimer = null;
  if (tabName === 'ia') {
    loadAIDashboard();
    _aiRefreshTimer = setInterval(loadAIDashboard, 10000);
  }
}

function openSettings(tabName = 'voz') {
  $('modalOverlay').classList.add('open');
  setSettingsTab(tabName);
}

function closeSettings() {
  $('modalOverlay').classList.remove('open');
  clearInterval(_aiRefreshTimer);
  _aiRefreshTimer = null;
}

function groupAIServices(stats) {
  const groups = new Map();
  const get = name => {
    const key = aiServiceKey(name);
    if (!groups.has(key)) groups.set(key, {
      key, name: aiServiceName(name), availableCount: 0, coolingCount: 0,
      healthTotal: 0, healthSamples: 0, calls: 0, responses: 0, failures: 0,
      totalTokens: 0, costUsd: 0, unpricedResponses: 0, latencyTotal: 0, latencySamples: 0,
    });
    return groups.get(key);
  };

  for (const service of stats.providers || []) {
    const group = get(service.name);
    if (service.available) group.availableCount++;
    if (service.available && service.cooling) group.coolingCount++;
    if (Number.isFinite(Number(service.health))) {
      group.healthTotal += Number(service.health);
      group.healthSamples++;
    }
  }
  for (const usage of stats.usage?.today?.providers || []) {
    const group = get(usage.provider);
    group.calls += Number(usage.calls) || 0;
    group.responses += Number(usage.responses) || 0;
    group.failures += Number(usage.failures) || 0;
    group.totalTokens += Number(usage.totalTokens) || 0;
    group.costUsd += Number(usage.costUsd) || 0;
    group.unpricedResponses += Number(usage.unpricedResponses) || 0;
    if (usage.avgLatencyMs && usage.responses) {
      group.latencyTotal += Number(usage.avgLatencyMs) * Number(usage.responses);
      group.latencySamples += Number(usage.responses);
    }
  }
  return [...groups.values()].map(group => ({
    ...group,
    available: group.availableCount > 0,
    waiting: group.availableCount > 0 && group.coolingCount >= group.availableCount,
    health: group.healthSamples ? Math.round(group.healthTotal / group.healthSamples) : 0,
    avgLatencyMs: group.latencySamples ? Math.round(group.latencyTotal / group.latencySamples) : 0,
  })).sort((a, b) => b.calls - a.calls || Number(b.available) - Number(a.available) || a.name.localeCompare(b.name));
}

function renderBudget(elementPrefix, budget) {
  const text = $(`${elementPrefix}BudgetText`);
  const fill = $(`${elementPrefix}BudgetFill`);
  if (!text || !fill) return;
  fill.className = 'ai-meter-fill';
  if (!budget?.enabled) {
    text.textContent = 'Não configurado';
    fill.style.width = '0%';
    return;
  }
  text.textContent = `${knownCost(budget.spentUsd)} de ${knownCost(budget.limitUsd)} · ${Math.round(budget.percent)}%`;
  fill.style.width = `${Math.min(100, Math.max(0, budget.percent))}%`;
  if (budget.status === 'warning') fill.classList.add('warning');
  if (budget.status === 'exceeded') fill.classList.add('exceeded');
}

function renderAIDashboard(stats) {
  const today = stats.usage?.today || {};
  const groups = groupAIServices(stats);
  $('aiAvailable').textContent = `${groups.filter(group => group.available).length}/${groups.length}`;
  $('aiCallsToday').textContent = compactNumber(today.calls);
  $('aiTextToday').textContent = compactNumber(today.totalTokens);
  $('aiCostToday').textContent = knownCost(today.costUsd);
  $('aiUpdatedAt').textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

  renderBudget('aiDaily', stats.usage?.budget?.daily);
  renderBudget('aiMonthly', stats.usage?.budget?.monthly);
  const partial = (today.unpricedResponses || 0) > 0;
  $('aiCoverageNote').textContent = partial
    ? `${today.unpricedResponses} resposta(s) sem tarifa informada. O custo mostrado é parcial.`
    : 'Todos os custos registrados hoje estão cobertos pelas tarifas conhecidas.';

  $('aiServiceTable').innerHTML = groups.map(group => {
    const stateClass = group.waiting ? 'waiting' : group.available ? 'online' : '';
    const stateLabel = group.waiting ? 'Em espera' : group.available ? 'Disponível' : 'Indisponível';
    const costLabel = group.unpricedResponses > 0
      ? (group.costUsd > 0 ? `${knownCost(group.costUsd)} + parcial` : 'Não informado')
      : knownCost(group.costUsd);
    return `<div class="ai-service-row">
      <div class="ai-service-top">
        <span class="ai-service-dot ${stateClass}"></span>
        <strong class="ai-service-name">${safeHtml(group.name)}</strong>
        <span class="ai-service-status ${stateClass}">${stateLabel}</span>
      </div>
      <div class="ai-service-metrics">
        <span class="ai-service-metric"><small>SAÚDE</small><strong>${group.health}%</strong></span>
        <span class="ai-service-metric"><small>RESPOSTAS</small><strong>${group.responses}</strong></span>
        <span class="ai-service-metric"><small>FALHAS</small><strong>${group.failures}</strong></span>
        <span class="ai-service-metric"><small>TEMPO MÉDIO</small><strong>${group.avgLatencyMs ? `${group.avgLatencyMs} ms` : '—'}</strong></span>
        <span class="ai-service-metric"><small>TEXTO</small><strong>${compactNumber(group.totalTokens)}</strong></span>
        <span class="ai-service-metric"><small>CUSTO</small><strong>${safeHtml(costLabel)}</strong></span>
      </div>
    </div>`;
  }).join('') || '<div class="ai-empty">Nenhum serviço configurado.</div>';

  $('aiRoutes').innerHTML = (stats.routing?.routes || []).map(route => {
    const path = [...new Set((route.providers || []).map(aiServiceName))];
    return `<div class="ai-route-row">
      <div class="ai-route-label">${safeHtml(AI_PROFILE_NAMES[route.profile] || route.profile)}</div>
      <div class="ai-route-path">${safeHtml(path.join(' → ') || 'Nenhuma opção disponível')}</div>
    </div>`;
  }).join('') || '<div class="ai-empty">Nenhuma ordem disponível.</div>';
}

async function loadAIDashboard() {
  const button = $('aiRefreshBtn');
  if (button?.classList.contains('loading')) return;
  button?.classList.add('loading');
  try {
    const response = await fetch('/api/providers');
    if (!response.ok) throw new Error('Falha ao consultar');
    renderAIDashboard(await response.json());
  } catch {
    $('aiUpdatedAt').textContent = 'Não foi possível atualizar agora.';
  } finally {
    button?.classList.remove('loading');
  }
}

$('settingsBtn').addEventListener('click', () => openSettings('voz'));
$('modalClose').addEventListener('click', closeSettings);
$('modalOverlay').addEventListener('click', e => { if (e.target === $('modalOverlay')) closeSettings(); });
document.querySelectorAll('.settings-tab').forEach(btn => btn.addEventListener('click', () => setSettingsTab(btn.dataset.tab)));
$('aiRefreshBtn')?.addEventListener('click', loadAIDashboard);
$('ollamaChip')?.addEventListener('click', () => openSettings('ia'));

// ─── Voice Cards & Selection ──────────────────────────
const VOICE_INFO = {
  faber:    { name: 'FABER',    engine: 'Piper (local)' },
  cadu:     { name: 'CADU',     engine: 'Piper (local)' },
  jeff:     { name: 'JEFF',     engine: 'Piper (local)' },
  edresson: { name: 'EDRESSON', engine: 'Piper (local)' },
  jarvis:   { name: 'JARVIS',   engine: 'edge-tts (online)' },
  samuel:   { name: 'SAMUEL',   engine: 'XTTS / Clone' },
};

function updateVoiceDisplay(voiceId) {
  const v = (voiceId || 'faber').toLowerCase();
  const info = VOICE_INFO[v] || { name: v.toUpperCase(), engine: 'Piper (local)' };
  const nameEl = $('vabName');
  const engEl  = $('vabEngine');
  if (nameEl) nameEl.textContent = info.name;
  if (engEl)  engEl.textContent  = info.engine;

  const cards = document.querySelectorAll('.voice-card');
  cards.forEach(c => {
    c.classList.toggle('selected', (c.dataset.voice || '').toLowerCase() === v);
  });

  const cloneSection = $('cloneSection');
  if (cloneSection) {
    cloneSection.style.display = v === 'samuel' ? 'block' : 'none';
  }
}

function applyVoice(voiceId, notify = false) {
  const v = (voiceId || 'faber').toLowerCase();
  state.voice = v;
  localStorage.setItem('voice', v);
  saveSetting('voice', v);
  updateVoiceDisplay(v);
  if (notify) {
    const info = VOICE_INFO[v] || { name: v.toUpperCase(), engine: 'Piper (local)' };
    addNotice(`🎙️ Voz selecionada: ${info.name} (${info.engine})`);
  }
}

function initVoiceCards() {
  const currentVoice = state.voice || localStorage.getItem('voice') || 'faber';
  updateVoiceDisplay(currentVoice);

  // Click em card → seleciona voz
  const cards = document.querySelectorAll('.voice-card');
  cards.forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('.voice-test-btn') || e.target.closest('.clone-upload-btn') || e.target.closest('input')) return;
      applyVoice(card.dataset.voice, true);
    });
  });

  // Botão de teste de voz
  document.querySelectorAll('.voice-test-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const voiceId = btn.dataset.voice;
      if (btn.classList.contains('playing')) return;
      btn.classList.add('playing');
      try {
        const resp = await fetch(`/api/tts/test?voice=${voiceId}`);
        if (resp.ok) {
          const blob = await resp.blob();
          const url  = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audio.play();
          audio.onended = () => { btn.classList.remove('playing'); URL.revokeObjectURL(url); };
        }
      } catch { /* ignore */ }
      finally { setTimeout(() => btn.classList.remove('playing'), 8000); }
    });
  });

  // Clone WAV upload
  const cloneInput = $('cloneFileInput');
  if (cloneInput) {
    cloneInput.addEventListener('change', async () => {
      const file = cloneInput.files[0];
      if (!file) return;
      const status = $('cloneStatus');
      if (status) { status.textContent = 'Enviando...'; status.className = 'clone-status'; }
      try {
        const buf  = await file.arrayBuffer();
        const resp = await fetch('/api/voices/clone', { method: 'POST', body: buf, headers: { 'Content-Type': 'audio/wav' } });
        const data = await resp.json();
        if (data.ok) {
          if (status) { status.textContent = `Referencia salva (${(data.size/1024).toFixed(0)}KB) — XTTS usara sua voz`; status.className = 'clone-status has-ref'; }
        } else {
          if (status) { status.textContent = data.error || 'Erro ao enviar'; status.className = 'clone-status'; }
        }
      } catch (err) {
        if (status) { status.textContent = 'Falha no upload'; status.className = 'clone-status'; }
      }
      cloneInput.value = '';
    });
  }

  // Verifica se já existe referencia de clone
  fetch('/api/voices').then(r => r.json()).then(voices => {
    const samuel = voices.find(v => v.id === 'samuel');
    const status = $('cloneStatus');
    if (status && samuel?.cloned) {
      status.textContent = 'Referencia de voz ativa — modo clonagem ON';
      status.className = 'clone-status has-ref';
    }
    // Marca vozes XTTS indisponíveis
    if (samuel && !samuel.available) {
      const card = document.querySelector('.voice-card[data-voice="samuel"]');
      if (card) card.setAttribute('title', 'XTTS não instalado — pip install TTS');
    }
  }).catch(() => {});
}

initVoiceCards();

// ─── Whisper STT local ────────────────────────────────
let _whisperActive = false;

async function startWhisper() {
  if (_whisperActive) { cancelWhisper(); return; }
  if (!state.connected) { addNotice('⚠ Conecte ao servidor antes de usar o Whisper.'); return; }

  interruptSamuel('voice_input');
  _whisperActive = true;
  const btn = $('whisperBtn');
  btn?.classList.add('recording');

  // Mostra barra de voz com status
  voiceBar.classList.add('active');
  voiceLabel.textContent    = 'WHISPER: CARREGANDO...';
  voiceTranscript.textContent = '';

  state.ws.send(JSON.stringify({
    type:      'stt_start',
    device:    state.micDevice,
    threshold: state.vadThreshold,
    model:     localStorage.getItem('whisperModel') || 'small',
  }));
}

function cancelWhisper() {
  _whisperActive = false;
  $('whisperBtn')?.classList.remove('recording');
  voiceBar.classList.remove('active');
  state.ws?.send(JSON.stringify({ type: 'stt_cancel' }));
}


// ─── Whisper: settings panel ──────────────────────────
async function checkWhisperAvailable() {
  try {
    const data = await fetch('/api/stt/check').then(r => r.json());
    state.whisperAvailable = data.available;
    const btn  = $('whisperBtn');
    if (data.available) {
      btn?.setAttribute('title', `Whisper local (${data.version}) — clique para falar`);
      btn?.classList.add('whisper-ready');
    } else {
      btn?.setAttribute('title', `Whisper não instalado — ${data.install}`);
      btn?.classList.add('whisper-unavailable');
    }
    return data.available;
  } catch {
    state.whisperAvailable = false;
    return false;
  }
}

// ─── Event listeners ──────────────────────────────────
sendBtn.addEventListener('click', () => state.thinking ? cancelGeneration() : sendMessage());
$('micBtn').addEventListener('click',   toggleMic);

// Voz DUPLEX: ouve continuamente, envia por fim de turno e interrompe por voz
$('duplexToggle')?.addEventListener('change', async (e) => {
  state.duplexMode = e.target.checked;
  localStorage.setItem('duplexMode', String(state.duplexMode));
  saveSetting('duplexMode', state.duplexMode);
  $('duplexCalRows').style.display = state.duplexMode ? 'block' : 'none';
  if (state.duplexMode) {
    const ok = await startDuplex();
    if (!ok) { state.duplexMode = false; e.target.checked = false; localStorage.setItem('duplexMode', 'false'); }
  } else {
    stopDuplex();
  }
});

// Calibração de latência do turno (visível só com duplex ativo)
function _syncDuplexCal() {
  const turn = parseInt($('duplexTurnSlider')?.value || '700', 10);
  const close = parseInt($('duplexCloseSlider')?.value || '350', 10);
  if ($('duplexTurnValue')) $('duplexTurnValue').textContent = (turn / 1000).toFixed(1) + 's';
  if ($('duplexCloseValue')) $('duplexCloseValue').textContent = (close / 1000).toFixed(2) + 's';
  localStorage.setItem('duplexTurnEndMs', String(turn));
  localStorage.setItem('duplexCloseDelayMs', String(close));
  _duplex?.updateConfig({ turnEndMs: turn, closeDelayMs: close });
}
$('duplexTurnSlider')?.addEventListener('input', _syncDuplexCal);
$('duplexCloseSlider')?.addEventListener('input', _syncDuplexCal);

// Estado inicial dos controles de calibração
(function _initDuplexCalUI() {
  const turn = parseInt(localStorage.getItem('duplexTurnEndMs') || '700', 10);
  const close = parseInt(localStorage.getItem('duplexCloseDelayMs') || '350', 10);
  const ts = $('duplexTurnSlider'), cs = $('duplexCloseSlider');
  if (ts) ts.value = String(turn);
  if (cs) cs.value = String(close);
  _syncDuplexCal();
})();
$('whisperBtn')?.addEventListener('click', startWhisper);
$('clearChatBtn')?.addEventListener('click', clearConversation);
sidebarToggle.addEventListener('click', toggleSidebar);
voiceCancel.addEventListener('click', () => {
  interruptSamuel('voice_cancel');
  if (_whisperActive) cancelWhisper();
  else stopRecording();
});
// ENTER no Modo Imersivo é tratado pelo listener ÚNICO em voice-mode.js
// (antes havia um duplicado aqui → _voiceModeConfirm disparava 2x por tecla)
messageInput.addEventListener('keydown', e => {
  // Som de digitação — só para teclas que produzem/alteram texto (não Enter, não modificadores/atalhos)
  if (window.SFX && e.key !== 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey
      && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) {
    window.SFX.key();
  }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});
messageInput.addEventListener('input', autoResize);


// ─── VoiceMode Mic & Dialog Controller ────────────────
window._voiceModePendingText = '';

window._voiceModeConfirm = function() {
  const txt = (window._voiceModePendingText || '').trim();
  if (window._vmRec) {
    try { window._vmRec.stop(); } catch { /* ok */ }
    window._vmRec = null;
  }
  const btn = document.getElementById('vmMicBtn');
  btn?.classList.remove('listening');
  window.VoiceMode?.showConfirm(false);

  if (txt && txt.length > 1 && !txt.startsWith('Ouvindo') && !txt.startsWith('Toque')) {
    window.SFX?.confirm();
    window.VoiceMode?.setState('thinking');
    window.VoiceMode?.setTranscript(`"${txt}"`);
    window.VoiceMode?.setHint('Samuel pensando na resposta...');
    sendMessage(txt);
    window._voiceModePendingText = '';
  } else {
    window.VoiceMode?.setState('idle');
    window.VoiceMode?.setTranscript('Toque no microfone para falar');
    window.VoiceMode?.setHint('Fale no microfone e tecle Enter para enviar');
  }
};

window._voiceModePauseMic = function() {
  if (_vmSilenceTimer) { clearTimeout(_vmSilenceTimer); _vmSilenceTimer = null; }
  if (window._vmRec) {
    try { window._vmRec.stop(); } catch { /* ok */ }
    window._vmRec = null;
  }
  const btn = document.getElementById('vmMicBtn');
  btn?.classList.remove('listening');
  window.VoiceMode?.setState('idle');
  const txt = (window._voiceModePendingText || '').trim();
  if (txt) {
    window.VoiceMode?.setHint('⏸️ Microfone pausado. Tecle Enter ou clique em ENTER para enviar.');
    window.VoiceMode?.showConfirm(true);
  } else {
    window.VoiceMode?.setTranscript('Toque no microfone para falar');
    window.VoiceMode?.setHint('Toque no microfone, fale e tecle Enter para enviar');
    window.VoiceMode?.showConfirm(false);
  }
};

window._voiceModeStartMic = function() {
  window.VoiceMode?.unlockAudio?.();

  // Se já está gravando, aciona a pausa para revisão
  if (window._vmRec) {
    window._voiceModePauseMic();
    return;
  }
  if (_whisperActive) { window.SFX?.micOff(); cancelWhisper(); return; }

  interruptSamuel('voice_mode_input');

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    window.VoiceMode?.setTranscript('Reconhecimento de voz não suportado neste navegador. Use Google Chrome ou Edge.');
    return;
  }

  const btn = document.getElementById('vmMicBtn');
  let orbMicStream = null;
  const stopOrbMic = () => {
    try { orbMicStream?.getTracks().forEach(t => t.stop()); } catch {}
    orbMicStream = null;
  };

  // Captura não-bloqueante apenas para alimentar a vibração visual da Orb 3D
  if (navigator.mediaDevices?.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        orbMicStream = stream;
        window.micGainValue = state.micSens; // sensibilidade (0.5–3.0×) aplicada no GainNode
        window.VoiceMode?.connectMicStream(stream);
      })
      .catch(() => { /* opcional — não impede o reconhecimento de voz */ });
  }

  const rec = new SR();
  rec.lang = 'pt-BR';
  rec.interimResults = true;
  rec.continuous = true;

  window._vmRec = rec;
  btn?.classList.add('listening');
  window.SFX?.micOn();
  window.VoiceMode?.setState('listening');
  window.VoiceMode?.setTranscript('Ouvindo... Pode falar');
  window.VoiceMode?.setHint('Fale no microfone e clique em ENTER ou tecle Enter no teclado para enviar.');
  window.VoiceMode?.showConfirm(Boolean(window._voiceModePendingText));

  let vmFinalText = ''; // finais acumulados (parciais vêm separados — evita texto duplicado ao vivo)
  rec.onresult = e => {
    let interim = '';
    for (let i = 0; i < e.results.length; i++) {
      if (e.results[i].isFinal) vmFinalText += e.results[i][0].transcript + ' ';
      else interim += e.results[i][0].transcript;
    }
    const txt = (vmFinalText + ' ' + interim).trim();
    if (!txt) return;
    window._voiceModePendingText = txt;
    // Texto ao vivo: cada palavra nova sobe animada no transcript do orb
    window.VoiceMode?.setTranscript(txt, { live: true });
    window.VoiceMode?.showConfirm(true);
    window.VoiceMode?.setHint('Tecle Enter no teclado ou clique no botão ENTER para enviar');

    // Auto-envio opcional: N ms após a última palavra reconhecida
    if (state.autoSend) {
      if (_vmSilenceTimer) clearTimeout(_vmSilenceTimer);
      _vmSilenceTimer = setTimeout(() => {
        _vmSilenceTimer = null;
        if (window._voiceModePendingText?.trim()) window._voiceModeConfirm?.();
      }, state.autoSendMs > 0 ? state.autoSendMs : 2000);
    }
  };

  rec.onend = () => {
    window._vmRec = null;
    stopOrbMic();
    btn?.classList.remove('listening');
  };

  rec.onerror = (ev) => {
    console.warn('[VoiceMode] erro:', ev.error);
    window._vmRec = null;
    stopOrbMic();
    btn?.classList.remove('listening');
    if (ev.error === 'not-allowed') {
      window.VoiceMode?.setState('idle');
      window.VoiceMode?.setTranscript('Microfone bloqueado. Permita o microfone no navegador.');
    } else if (ev.error === 'network') {
      window.VoiceMode?.setTranscript('Erro de rede na voz do Chrome. Acesse via http://localhost:5070 para usar voz sem erro de SSL.');
    } else if (ev.error === 'no-speech') {
      if (!window._voiceModePendingText) {
        window.VoiceMode?.setTranscript('Toque no microfone para falar');
        window.VoiceMode?.setHint('Toque no microfone, fale e tecle Enter para enviar');
      }
    } else {
      window.VoiceMode?.setTranscript(`Erro: ${ev.error}. Toque no microfone para tentar.`);
    }
  };

  try {
    rec.start();
  } catch (err) {
    console.warn('[VoiceMode] rec.start:', err);
    window._vmRec = null;
    stopOrbMic();
    btn?.classList.remove('listening');
  }
};

let _vmSilenceTimer = null; // timer do auto-envio no Modo Imersivo (antes: variável inexistente → ReferenceError)

window._voiceModeStopMic = function() {
  if (_vmSilenceTimer) { clearTimeout(_vmSilenceTimer); _vmSilenceTimer = null; }
  if (window._vmRec) { try { window._vmRec.stop(); } catch { /* ok */ } window._vmRec = null; }
  if (_whisperActive) { try { cancelWhisper(); } catch { /* ok */ } }
  window._voiceModePendingText = '';
  window.VoiceMode?.showConfirm?.(false);
  window.VoiceMode?.setHint?.('');
};

// ─── Histórico de sessões (estilo ChatGPT/Claude) ─────

// ── Pins e exportação de conversas ────────────────────

/** Conjunto de sessões marcadas como importantes (persistido no servidor + localStorage). */
let _pinnedSessions = new Set(JSON.parse(localStorage.getItem('pinnedSessions') || '[]'));

function persistPinnedSessions() {
  const arr = [..._pinnedSessions];
  localStorage.setItem('pinnedSessions', JSON.stringify(arr));
  saveSetting('pinnedSessions', JSON.stringify(arr)); // o servidor aceita como string
}

window.togglePinSession = function(sessionId) {
  if (_pinnedSessions.has(sessionId)) _pinnedSessions.delete(sessionId);
  else _pinnedSessions.add(sessionId);
  persistPinnedSessions();
  renderHistoryList(document.getElementById('historySearch')?.value || '');
};

/** Busca as mensagens de uma sessão e devolve {ok, messages:[{role,content,timestamp}]}. */
async function fetchSessionMessages(sessionId) {
  const res = await fetch(`/api/sessions/messages?sessionId=${encodeURIComponent(sessionId)}`);
  return res.json();
}

/** Exporta a conversa ativa (sessionId vazio) ou uma do histórico, em Markdown ou JSON. */
window.exportConversation = async function(sessionId = '', format = 'md') {
  const id = sessionId || state.sessionId;
  try {
    const data = await fetchSessionMessages(id);
    if (!data.ok || !data.messages?.length) { addNotice('Nada para exportar nesta conversa.'); return; }

    let content, mime, ext;
    if (format === 'json') {
      content = JSON.stringify({ sessionId: id, exportedAt: new Date().toISOString(), messages: data.messages }, null, 2);
      mime = 'application/json'; ext = 'json';
    } else {
      const lines = [`# Conversa Samuel AI — ${id}`, ``];
      for (const m of data.messages) {
        const t = new Date(Number(m.timestamp) || Date.now()).toLocaleString('pt-BR');
        lines.push(`**${m.role === 'user' ? '👤 Você' : '🤖 Samuel'}** · ${t}`, ``, m.content, ``);
      }
      content = lines.join('\n');
      mime = 'text/markdown'; ext = 'md';
    }
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `samuel-${id.slice(0, 18)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    addNotice(`📤 Conversa exportada em <b>${ext.toUpperCase()}</b>.`);
  } catch (e) {
    addNotice(`⚠ Exportação falhou: ${Utils.escapeHtml(e.message)}`);
  }
};

/** Recarrega na tela as mensagens da sessão atual (chamado no boot). */
async function loadCurrentSessionHistory() {
  try {
    const res = await fetch(`/api/sessions/messages?sessionId=${encodeURIComponent(state.sessionId)}`);
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.messages) || data.messages.length === 0) return;
    for (const m of data.messages) {
      addMessage(m.role === 'user' ? 'user' : 'ai', m.content);
    }
    chatBox.scrollTop = chatBox.scrollHeight;
    addNotice(`📜 ${data.messages.length} mensagens da sessão anterior restauradas.`);
  } catch { /* silencioso — sem histórico é um estado válido */ }
}

/** Lista sessões passadas no painel lateral, com busca e agrupamento por data. */
async function openHistoryPanel() {
  const panel = document.getElementById('historyPanel');
  if (!panel) return;
  panel.classList.add('open');
  await renderHistoryList('');
}

/** Busca (se q) ou lista (se vazio) e renderiza agrupado por data. */
async function renderHistoryList(q) {
  const listEl = document.getElementById('historyList');
  if (!listEl) return;
  listEl.innerHTML = '<div class="history-empty">Carregando…</div>';
  try {
    let groups; // [{ label, items: [{sessionId,title,snippet,msgCount,lastTs}] }]
    if (q && q.trim().length >= 2) {
      const res = await fetch(`/api/sessions/search?q=${encodeURIComponent(q.trim())}`);
      const data = await res.json();
      if (!data.ok) { listEl.innerHTML = '<div class="history-empty">Erro na busca.</div>'; return; }
      const items = data.results.map(r => ({ ...r, title: r.snippet }));
      groups = [{ label: `RESULTADOS (${items.length})`, items }];
    } else {
      const res = await fetch('/api/sessions');
      const data = await res.json();
      if (!data.ok) { listEl.innerHTML = '<div class="history-empty">Não consegui carregar o histórico.</div>'; return; }
      const sessions = data.sessions.filter(s => s.sessionId !== state.sessionId && s.msgCount > 0);
      groups = groupByDate(sessions);
    }
    listEl.innerHTML = '';
    if (groups.length === 0) {
      listEl.innerHTML = `<div class="history-empty">${q ? 'Nada encontrado.' : 'Nenhuma conversa anterior.'}</div>`;
      return;
    }
    // Sessões fixadas sobem para o topo como grupo próprio
    const pinned = groups.flatMap(g => g.items.filter(s => _pinnedSessions.has(s.sessionId)));
    if (pinned.length > 0) {
      groups = [
        { label: `📌 FIXADAS (${pinned.length})`, items: pinned },
        ...groups.map(g => ({ ...g, items: g.items.filter(s => !_pinnedSessions.has(s.sessionId)) }))
                  .filter(g => g.items.length > 0),
      ];
    }
    for (const g of groups) {
      const h = document.createElement('div');
      h.className = 'history-group-label';
      h.textContent = g.label;
      listEl.appendChild(h);
      for (const s of g.items) {
        const item = document.createElement('div');
        item.className = 'history-item';
        const dt = new Date(s.lastTs).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        const isPinned = _pinnedSessions.has(s.sessionId);
        item.innerHTML = `
          <button class="history-open" title="Abrir conversa">
            <span class="history-preview">${isPinned ? '📌 ' : ''}${escapeHtml(s.title || '(sem título)')}</span>
            <span class="history-meta">${dt} · ${s.msgCount} msgs</span>
          </button>
          <span class="history-actions">
            <button class="history-act pin-btn ${isPinned ? 'pinned' : ''}" title="${isPinned ? 'Desmarcar' : 'Marcar como importante'}">★</button>
            <button class="history-act export-btn" title="Exportar em Markdown">⬇</button>
          </span>
        `;
        item.querySelector('.history-open').onclick = () => switchToSession(s.sessionId);
        item.querySelector('.pin-btn').onclick = (e) => { e.stopPropagation(); window.togglePinSession(s.sessionId); };
        item.querySelector('.export-btn').onclick = (e) => { e.stopPropagation(); window.exportConversation(s.sessionId, 'md'); };
        listEl.appendChild(item);
      }
    }
  } catch { listEl.innerHTML = '<div class="history-empty">Erro ao buscar histórico.</div>'; }
}

/** Agrupa sessões por data: Hoje / Ontem / Últimos 7 dias / Anteriores. */
function groupByDate(sessions) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const last7 = startOfToday - 7 * 86400000;
  const buckets = [
    { label: 'HOJE', items: [] },
    { label: 'ONTEM', items: [] },
    { label: 'ÚLTIMOS 7 DIAS', items: [] },
    { label: 'ANTERIORES', items: [] },
  ];
  for (const s of sessions) {
    if (s.lastTs >= startOfToday) buckets[0].items.push(s);
    else if (s.lastTs >= startOfYesterday) buckets[1].items.push(s);
    else if (s.lastTs >= last7) buckets[2].items.push(s);
    else buckets[3].items.push(s);
  }
  return buckets.filter(b => b.items.length > 0);
}

/** Debounce simples para o campo de busca. */
let _historySearchTimer = null;
function onHistorySearchInput(value) {
  clearTimeout(_historySearchTimer);
  _historySearchTimer = setTimeout(() => renderHistoryList(value), 250);
}

/** Troca a sessão ativa para uma passada e renderiza as mensagens dela. */
function switchToSession(sessionId) {
  if (state.thinking) return;
  stopCurrentAudio();
  state.sessionId = sessionId;
  localStorage.setItem('samuelSessionId', sessionId);
  chatBox.querySelectorAll('.message, .notice-bar, .thinking-row').forEach(el => el.remove());
  document.getElementById('historyPanel')?.classList.remove('open');
  loadCurrentSessionHistory();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

document.getElementById('historyBtn')?.addEventListener('click', openHistoryPanel);
document.getElementById('historyCloseBtn')?.addEventListener('click', () => {
  document.getElementById('historyPanel')?.classList.remove('open');
});
document.getElementById('historySearch')?.addEventListener('input', (e) => onHistorySearchInput(e.target.value));

// ─── Autentica, carrega configurações e inicia ────────
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
bootstrapSecurity().then(async authenticated => {
  if (!authenticated) {
    setStatus('disconnected', 'BLOQUEADO');
    addNotice('Acesso não liberado. Recarregue a página e informe o código exibido ao iniciar o Samuel.');
    return;
  }
  await loadSettings();
  await loadMicDevices();
  await loadCurrentSessionHistory(); // restaura a conversa da sessão atual (estilo ChatGPT)
  updateClock();
  updateOllamaChip();
  updateModeChip();
  setInterval(updateClock, 30000);
  setInterval(updateOllamaChip, 5000); // chip do modelo ao vivo (igual o terminal)
  setInterval(updateModeChip, 10000);
  connect();
  checkWhisperAvailable();

  // Sessão de voz DUPLEX: se estava ativa antes, religa automaticamente
  if (state.duplexMode) startDuplex();

  // Service Worker: cache de assets (funciona em https e localhost)
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/service-worker.js')
      .catch(err => console.warn('[SW] registro falhou:', err.message));
  }
});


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
  calibrated: localStorage.getItem('micCalibrated') === 'true',
  voice:      localStorage.getItem('voice') || 'jarvis',
};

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
    if (s.voice) {
      state.voice = s.voice;
      localStorage.setItem('voice', s.voice);
      document.querySelectorAll('.voice-card').forEach(c => c.classList.toggle('selected', c.dataset.voice === s.voice));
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
  } catch { /* usa localStorage como fallback */ }
}

// ─── DOM ──────────────────────────────────────────────
const $ = id => document.getElementById(id);
const chatBox          = $('chatBox');
const messageInput     = $('messageInput');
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
const IS_HTTPS = location.protocol === 'https:';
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
  statProto.textContent = 'HTTPS';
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
loadMicDevices();

// ─── WebSocket ────────────────────────────────────────
function getWSUrl() {
  const proto = IS_HTTPS ? 'wss' : 'ws';
  return `${proto}://${location.host}`;
}

function connect() {
  state.ws = new WebSocket(getWSUrl());
  state.ws.onopen    = () => { state.connected = true;  setStatus('connected', 'ONLINE'); };
  state.ws.onclose   = () => { state.connected = false; setStatus('disconnected', 'OFFLINE'); setTimeout(connect, 3000); };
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

function handleMsg(data) {
  switch (data.type) {
    case 'welcome':
      hideWelcome();
      addMessage('ai', data.message);
      break;
    case 'thinking':
      setStatus('thinking', 'PROCESSANDO');
      logoCore.classList.add('thinking');
      showThinking('ANALISANDO...');
      break;
    case 'update':
      updateThinking(data.message || 'EXECUTANDO...');
      break;
    case 'stt_loading':
      voiceLabel.textContent = 'WHISPER: BAIXANDO MODELO...';
      voiceTranscript.textContent = '(primeira vez — aguarde ~30s)';
      break;
    case 'stt_listening':
      voiceLabel.textContent = 'WHISPER: OUVINDO...';
      voiceTranscript.textContent = '';
      $('whisperBtn')?.classList.add('recording');
      break;
    case 'stt_result':
      _whisperActive = false;
      $('whisperBtn')?.classList.remove('recording');
      voiceBar.classList.remove('active');
      if (data.success && data.text) {
        messageInput.value = data.text;
        autoResize();
        voiceTranscript.textContent = data.text;
        setTimeout(() => sendMessage(), 300);
      } else {
        addNotice(`⚠ Whisper: ${data.error || 'Nada reconhecido.'}`);
      }
      break;
    case 'stt_cancelled':
      _whisperActive = false;
      $('whisperBtn')?.classList.remove('recording');
      voiceBar.classList.remove('active');
      break;
    case 'stream_token':
      removeThinking();
      appendStreamToken(data.token);
      break;
    case 'response':
      removeThinking();
      logoCore.classList.remove('thinking');
      setStatus('connected', 'ONLINE');
      if (_streamingEl) {
        finalizeStreamingMessage(data.toolsUsed);
      } else {
        addMessage('ai', data.message, data.toolsUsed);
      }
      break;
    case 'audio':
      if (state.ttsEnabled) playAudioBase64(data.data, data.mime);
      break;
    case 'error':
      removeThinking();
      logoCore.classList.remove('thinking');
      setStatus('connected', 'ONLINE');
      addMessage('ai', `❌ ${data.message}`);
      break;
  }
}

// ─── TTS ──────────────────────────────────────────────
let _currentAudio = null;

function playAudioBase64(base64, mime = 'audio/mpeg') {
  try {
    // Para áudio anterior se ainda estiver tocando
    if (_currentAudio) { _currentAudio.pause(); _currentAudio = null; }
    const bytes  = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const blob   = new Blob([bytes], { type: mime });
    const url    = URL.createObjectURL(blob);
    const audio  = new Audio(url);
    audio.onended = () => {
      URL.revokeObjectURL(url); _currentAudio = null;
      if (window.VoiceMode?.isOpen()) window.VoiceMode.setState('idle');
    };
    _currentAudio = audio;
    if (window.VoiceMode?.isOpen()) {
      window.VoiceMode.connectAudioElement(audio);
      window.VoiceMode.setState('speaking');
    }
    audio.play().catch(e => console.warn('[TTS] play:', e.message));
  } catch (e) { console.warn('[TTS]', e.message); }
}

// ─── STT — Microfone ──────────────────────────────────
async function toggleMic() {
  if (state.recording) { stopRecording(); return; }
  if (!IS_HTTPS) {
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
  recognition.continuous       = false;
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

  recognition.onresult = (ev) => {
    let final = '', interim = '';
    for (const r of ev.results) {
      if (r.isFinal) final += r[0].transcript;
      else interim += r[0].transcript;
    }
    const text = final || interim;
    messageInput.value = text;
    autoResize();
    if (voiceTranscript) voiceTranscript.textContent = text;
    if (final) voiceLabel.textContent = '✓ CONFIRMADO';
  };

  recognition.onend = () => {
    const text = messageInput.value.trim();
    stopRecording();
    if (text) setTimeout(() => sendMessage(), 350);
    else addNotice('Nada detectado — tente falar mais alto ou calibre o microfone (⚙ → Calibrar Mic).');
  };

  recognition.onerror = (ev) => {
    stopRecording();
    const msgs = {
      'not-allowed': '❌ Microfone bloqueado. Clique no 🔒 no navegador e permita.',
      'no-speech':   '⚠ Nenhuma fala detectada. Calibre o microfone.',
      'network':     IS_HTTPS ? '⚠ Erro no servidor de voz do Google. Tente novamente.' : '❌ Voz requer HTTPS. Acesse https://localhost:5443',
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
function stopCurrentAudio() {
  if (_currentAudio) {
    _currentAudio.pause();
    _currentAudio.currentTime = 0;
    _currentAudio = null;
  }
}

function sendMessage(text) {
  const msg = (text !== undefined ? text : messageInput.value).trim();
  if (!msg || !state.connected || state.thinking) return;
  stopCurrentAudio(); // interrompe voz em andamento
  hideWelcome();
  addMessage('user', msg);
  if (text === undefined) { messageInput.value = ''; autoResize(); }
  const voice = state.voice || 'jarvis';
  state.ws.send(JSON.stringify({ type: 'chat', message: msg, voice }));
  state.thinking = true;
}
window.sendQuick = (text) => sendMessage(text);

// ─── UI helpers ───────────────────────────────────────
function hideWelcome() {
  if (welcomeScreen?.parentNode) {
    welcomeScreen.style.transition = 'opacity 0.3s';
    welcomeScreen.style.opacity    = '0';
    setTimeout(() => welcomeScreen?.remove(), 300);
  }
}

function addMessage(role, content, toolsUsed = []) {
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

  chatBox.appendChild(wrap);
  scrollBottom();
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
  state.thinking   = false;
}

function setStatus(type, text) {
  statusDot.className  = `status-dot ${type}`;
  statusText.textContent = text;
}

function scrollBottom() { chatBox.scrollTop = chatBox.scrollHeight; }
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

function finalizeStreamingMessage(toolsUsed = []) {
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
$('settingsBtn').addEventListener('click', () => $('modalOverlay').classList.add('open'));
$('modalClose').addEventListener('click',  () => $('modalOverlay').classList.remove('open'));
$('modalOverlay').addEventListener('click', e => { if (e.target === $('modalOverlay')) $('modalOverlay').classList.remove('open'); });

// ─── Voice Cards ─────────────────────────────────────
function initVoiceCards() {
  const cards = document.querySelectorAll('.voice-card');

  function selectCard(voiceId) {
    cards.forEach(c => c.classList.toggle('selected', c.dataset.voice === voiceId));
    state.voice = voiceId;
    saveSetting('voice', voiceId);
    // Mostra clone section apenas no Samuel
    const cloneSection = $('cloneSection');
    if (cloneSection) cloneSection.parentElement.classList.contains('selected');
  }

  // Seleciona a voz salva
  selectCard(state.voice || 'jarvis');

  // Click em card → seleciona voz
  cards.forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('.voice-test-btn') || e.target.closest('.clone-upload-btn') || e.target.closest('input')) return;
      selectCard(card.dataset.voice);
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
$('sendBtn').addEventListener('click',  () => sendMessage());
$('micBtn').addEventListener('click',   toggleMic);
$('whisperBtn')?.addEventListener('click', startWhisper);
sidebarToggle.addEventListener('click', toggleSidebar);
voiceCancel.addEventListener('click', () => {
  if (_whisperActive) cancelWhisper();
  else stopRecording();
});
messageInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});
messageInput.addEventListener('input', autoResize);


// ─── VoiceMode mic ────────────────────────────────────
window._voiceModeStartMic = function() {
  if (state.whisperAvailable && state.connected) {
    startWhisper();
  } else if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR(); rec.lang='pt-BR'; rec.interimResults=true; rec.continuous=false;
    const btn = document.getElementById('vmMicBtn');
    btn?.classList.add('listening');
    window.VoiceMode?.setState('listening'); window.VoiceMode?.setTranscript('Ouvindo...');
    rec.onresult = e => window.VoiceMode?.setTranscript(Array.from(e.results).map(r=>r[0].transcript).join(''));
    let orbMicStream = null;
    const stopOrbMic = () => { orbMicStream?.getTracks().forEach(t => t.stop()); orbMicStream = null; };
    rec.onend = () => {
      stopOrbMic();
      btn?.classList.remove('listening');
      const txt = document.getElementById('vmTranscript')?.textContent?.trim();
      if (txt && txt !== 'Ouvindo...' && txt !== 'Toque no microfone para começar') {
        window.VoiceMode?.setState('thinking'); sendMessage(txt);
      } else {
        window.VoiceMode?.setState('idle'); window.VoiceMode?.setTranscript('Toque no microfone para começar');
      }
    };
    rec.onerror = () => {
      stopOrbMic();
      btn?.classList.remove('listening');
      window.VoiceMode?.setState('idle'); window.VoiceMode?.setTranscript('Erro no microfone');
      setTimeout(() => window.VoiceMode?.setTranscript('Toque no microfone para começar'), 2000);
    };
    rec.start();
    navigator.mediaDevices?.getUserMedia({audio:true}).then(s=>{ orbMicStream = s; window.VoiceMode?.connectMicStream(s); }).catch(()=>{});
  }
};

// ─── Carrega configurações do servidor e inicia ───────
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
loadSettings().finally(() => {
  connect();
  checkWhisperAvailable();
});


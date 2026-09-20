/**
 * SAMUEL AI — Voice Mode
 * Modo imersivo de conversa por voz com color_orb.glb
 *
 * Estados: idle → listening → thinking → speaking → idle
 * Audio: Web Audio API AnalyserNode para volume real
 *
 * FIX v2: close() agora executa disconnectAudio() (antes não existia → ReferenceError
 * quebrava o botão X e o ESC). Cleanup completo: mic stream, mixer/AnimationMixer,
 * audioCtx fechado, geometrias Three.js dispostas, buffer do analyser reutilizado.
 */
(function () {
  'use strict';

  const GLB_PATH = '/assets/models/color_orb.glb';

  const STATES = {
    idle:      { label: 'AGUARDANDO',    color: '#00c8ff', rotSpeed: 0.004, pulseFreq: 1.2, pulseAmp: 0.018, emissive: 1.2, ringRot: 0.002 },
    listening: { label: 'OUVINDO',       color: '#00ff9d', rotSpeed: 0.006, pulseFreq: 3.5, pulseAmp: 0.000, emissive: 1.8, ringRot: 0.006 },
    thinking:  { label: 'PROCESSANDO',   color: '#a855f7', rotSpeed: 0.018, pulseFreq: 6.0, pulseAmp: 0.055, emissive: 2.8, ringRot: 0.022 },
    speaking:  { label: 'RESPONDENDO',   color: '#ff7a00', rotSpeed: 0.008, pulseFreq: 0.0, pulseAmp: 0.000, emissive: 2.2, ringRot: 0.009 },
  };

  let renderer, scene, camera, clock;
  let orbGroup = null;
  let ringMesh = null;
  let orbMesh  = null;
  let mixer    = null;
  let aura     = null;

  let currentState = 'idle';
  let targetCfg    = { ...STATES.idle };
  let lerpCfg      = { ...STATES.idle };
  let volume       = 0;
  let targetVolume = 0;

  let audioCtx     = null;
  let analyser     = null;   // usado pelo TTS (conectado ao destination)
  let micAnalyser  = null;   // usado pelo microfone (NÃO conectado ao destination)
  let micSource    = null;   // MediaStreamSource atual (para desconectar no cleanup)
  let micGain      = null;   // GainNode — sensibilidade ajustável do microfone
  let analyserBuf  = null;   // buffer único reutilizado (evita alloc por frame)
  let micBuf       = null;
  let micStreamRef = null;   // stream mantido aberto p/ transcrição contínua

  const overlay  = document.getElementById('vmOverlay');
  const canvas   = document.getElementById('vmCanvas');
  const dotEl    = document.getElementById('vmDot');
  const labelEl  = document.getElementById('vmLabel');
  const transEl    = document.getElementById('vmTranscript');
  const hintEl     = document.getElementById('vmHint');
  const exitBtn    = document.getElementById('vmExitBtn');
  const micBtn     = document.getElementById('vmMicBtn');
  const confirmBtn = document.getElementById('vmConfirmBtn');
  // Elementos da sessão de voz duplex (VOZ CONTÍNUA)
  const bargeEl    = document.getElementById('vmBargeIndicator');
  const duplexBadge = document.getElementById('vmDuplexBadge');

  function initThree() {
    if (renderer) return;

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding      = THREE.sRGBEncoding;
    renderer.toneMapping         = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.4;

    scene = new THREE.Scene();
    scene.background = null;

    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0, 4.2);

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const key  = new THREE.PointLight(0xff8844, 4.0, 20); key.position.set(2, 2, 3);
    const fill = new THREE.PointLight(0x4488ff, 2.0, 15); fill.position.set(-3, 0, 1);
    const top  = new THREE.PointLight(0xffffff, 1.5, 15); top.position.set(0, 4, 0);
    scene.add(key, fill, top);
    renderer._lights = { key, fill, top };

    aura = buildAura();
    scene.add(aura);

    clock = new THREE.Clock();
    resizeCanvas();
    animate();
  }

  const _onResize = () => resizeCanvas();
  window.addEventListener('resize', _onResize);

  function resizeCanvas() {
    if (!overlay || !renderer) return;
    const w = overlay.clientWidth  || window.innerWidth;
    const h = overlay.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    if (camera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }

  function loadGLB() {
    if (orbGroup) return;
    if (labelEl) labelEl.textContent = 'CARREGANDO...';

    const loader = new THREE.GLTFLoader();
    loader.load(GLB_PATH, (gltf) => {
      if (labelEl) labelEl.textContent = STATES[currentState].label;
      orbGroup = gltf.scene;

      const box    = new THREE.Box3().setFromObject(orbGroup);
      const center = box.getCenter(new THREE.Vector3());
      const size   = box.getSize(new THREE.Vector3());
      const scale  = 1.6 / Math.max(size.x, size.y, size.z);
      orbGroup.position.copy(center.multiplyScalar(-scale));
      orbGroup.scale.setScalar(scale);
      orbGroup.userData.baseScale = scale;

      let maxVerts = 0;
      orbGroup.traverse(node => {
        if (!node.isMesh) return;
        const verts = node.geometry?.attributes?.position?.count || 0;
        if (verts > maxVerts) { maxVerts = verts; orbMesh = node; }
      });
      let secondMax = 0;
      orbGroup.traverse(node => {
        if (!node.isMesh || node === orbMesh) return;
        const verts = node.geometry?.attributes?.position?.count || 0;
        if (verts > secondMax) { secondMax = verts; ringMesh = node; }
      });

      if (gltf.animations?.length) {
        mixer = new THREE.AnimationMixer(orbGroup);
        gltf.animations.forEach(clip => mixer.clipAction(clip).play());
      }

      scene.add(orbGroup);
      console.log('[VoiceMode] color_orb.glb carregado');
    }, null, (err) => {
      console.error('[VoiceMode] Erro GLB:', err);
      const geo = new THREE.IcosahedronGeometry(1.2, 6);
      const mat = new THREE.MeshPhysicalMaterial({ color: 0xff6600, emissive: 0xff4400, emissiveIntensity: 1.5, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.9 });
      orbGroup = new THREE.Mesh(geo, mat);
      orbMesh  = orbGroup;
      orbGroup.userData.baseScale = 1;
      scene.add(orbGroup);
    });
  }

  function buildAura() {
    const N = 240, geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N*3), sd = new Float32Array(N), sz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const r = 1.8 + Math.random()*2.4, th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
      pos[i*3] = r*Math.sin(ph)*Math.cos(th); pos[i*3+1] = r*Math.sin(ph)*Math.sin(th); pos[i*3+2] = r*Math.cos(ph);
      sd[i] = Math.random()*100; sz[i] = Math.random()*3.5+1;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
    geo.setAttribute('aSeed',    new THREE.BufferAttribute(sd,1));
    geo.setAttribute('aSize',    new THREE.BufferAttribute(sz,1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime:{value:0}, uColor:{value:new THREE.Color(0xff7700)}, uIntensity:{value:0.5} },
      vertexShader:`attribute float aSeed;attribute float aSize;uniform float uTime;uniform float uIntensity;varying float vA;void main(){float t=uTime*0.1+aSeed;vec3 p=position;float r=length(p.xz);float a=atan(p.z,p.x)+t*0.18;p.x=cos(a)*r;p.z=sin(a)*r;p.y+=sin(t*0.8+aSeed)*0.2;vA=(sin(t*1.2+aSeed*2.1)*0.5+0.5)*0.6*uIntensity;vec4 mv=modelViewMatrix*vec4(p,1.);gl_PointSize=aSize*(320./-mv.z);gl_Position=projectionMatrix*mv;}`,
      fragmentShader:`uniform vec3 uColor;varying float vA;void main(){float d=distance(gl_PointCoord,vec2(.5));if(d>.5)discard;gl_FragColor=vec4(uColor,(1.-smoothstep(0.,.5,d))*vA);}`,
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.userData.isAura = true;
    return pts;
  }

  function animate() {
    requestAnimationFrame(animate);
    if (!overlay || overlay.classList.contains('vm-hidden')) return;

    const t = clock.getElapsedTime(), lr = 0.04;
    lerpCfg.rotSpeed  += (targetCfg.rotSpeed  - lerpCfg.rotSpeed)  * lr;
    lerpCfg.pulseFreq += (targetCfg.pulseFreq - lerpCfg.pulseFreq) * lr;
    lerpCfg.pulseAmp  += (targetCfg.pulseAmp  - lerpCfg.pulseAmp)  * lr;
    lerpCfg.emissive  += (targetCfg.emissive  - lerpCfg.emissive)  * lr;
    lerpCfg.ringRot   += (targetCfg.ringRot   - lerpCfg.ringRot)   * lr;

    // Durante escuta usa micAnalyser (sem loopback); nos outros estados usa analyser do TTS
    const activeAnalyser = (currentState === 'listening' && micAnalyser) ? micAnalyser : analyser;
    if (activeAnalyser) {
      if (activeAnalyser === micAnalyser) {
        if (!micBuf) micBuf = new Uint8Array(micAnalyser.frequencyBinCount);
        micAnalyser.getByteFrequencyData(micBuf);
        targetVolume = micBuf.reduce((a,b)=>a+b,0) / micBuf.length / 255;
      } else {
        if (!analyserBuf) analyserBuf = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(analyserBuf);
        targetVolume = analyserBuf.reduce((a,b)=>a+b,0) / analyserBuf.length / 255;
      }
    }
    volume += (targetVolume - volume) * 0.15;

    if (mixer) mixer.update(0.016 * (currentState === 'thinking' ? 2.5 : 1.0));

    if (orbGroup) {
      const bs = orbGroup.userData.baseScale || 1;
      let sc = (currentState === 'speaking' || currentState === 'listening')
        ? bs * (1.0 + volume * 0.45)
        : bs * (1.0 + Math.sin(t * lerpCfg.pulseFreq) * lerpCfg.pulseAmp);
      orbGroup.scale.setScalar(sc);
      orbGroup.rotation.y += lerpCfg.rotSpeed;
      orbGroup.position.y  = Math.sin(t * 0.6) * 0.04;
      if (ringMesh) { ringMesh.rotation.x += lerpCfg.ringRot * 1.3; ringMesh.rotation.z += lerpCfg.ringRot * 0.7; }

      const stateColor = new THREE.Color(targetCfg.color);
      orbGroup.traverse(node => {
        if (!node.isMesh || !node.material) return;
        if (node.material.emissive) {
          node.material.emissive.lerp(stateColor, 0.04);
          node.material.emissiveIntensity += (lerpCfg.emissive - node.material.emissiveIntensity) * 0.05;
        }
      });
    }

    if (renderer._lights) {
      const { key, fill } = renderer._lights;
      key.color.lerp(new THREE.Color(targetCfg.color), 0.03);
      key.intensity  = lerpCfg.emissive * 1.8 * (1 + volume * 0.6);
      fill.intensity = lerpCfg.emissive * 0.8;
    }

    if (aura) {
      aura.material.uniforms.uTime.value      = t;
      aura.material.uniforms.uIntensity.value = 0.4 + volume * 1.2 + (currentState === 'thinking' ? 0.5 : 0);
      aura.material.uniforms.uColor.value.lerp(new THREE.Color(targetCfg.color), 0.03);
      aura.rotation.y = t * 0.02;
    }

    renderer.render(scene, camera);
  }

  function setState(s) {
    if (!STATES[s]) s = 'idle';
    currentState = s;
    targetCfg = { ...STATES[s] };
    if (labelEl) labelEl.textContent = STATES[s].label;
    if (dotEl)   { dotEl.style.background = STATES[s].color; dotEl.style.boxShadow = `0 0 10px ${STATES[s].color}`; }
    overlay?.setAttribute('data-state', s);
  }

  // Transcript: modo "ao vivo" faz cada palavra subir com leve fade/blur conforme você fala.
  // Texto antigo some por cima atrás de um degradê (não polui o orb em falas longas).
  let _lastWords = [];

  function setTranscript(text, opts = {}) {
    if (!transEl) return;
    text = text || '';

    // Mensagens de status (prompts, "Ouvindo...", etc.) → texto simples, sem animação
    if (!opts.live) {
      _lastWords = [];
      transEl.classList.remove('vm-transcript-live');
      transEl.textContent = text;
      return;
    }

    // Modo ao vivo: anexa só as palavras NOVAS animando a subida
    transEl.classList.add('vm-transcript-live');
    const words = text.trim().split(/\s+/).filter(Boolean);

    // quantas palavras coincidem com o render anterior (prefixo comum)
    let common = 0;
    while (common < words.length && common < _lastWords.length && words[common] === _lastWords[common]) common++;

    // se o texto mudou/encolheu (ex.: correção do reconhecimento), reconstrói
    if (common < _lastWords.length) { transEl.textContent = ''; common = 0; }

    for (let i = common; i < words.length; i++) {
      const span = document.createElement('span');
      span.className = 'vm-word';
      span.textContent = words[i] + ' ';
      transEl.appendChild(span);
    }
    _lastWords = words;
    transEl.scrollTop = transEl.scrollHeight; // mantém as palavras novas visíveis embaixo
  }

  // ── Modo karaoke ──────────────────────────────────────
  // Mostra a resposta do Samuel palavra por palavra, sincronizada com o stream:
  // a palavra atual brilha, as anteriores ficam esmaecidas.
  function resetKaraoke() {
    _lastWords = [];
    if (!transEl) return;
    transEl.classList.add('vm-transcript-live');
    transEl.textContent = '';
  }

  function appendKaraokeToken(token) {
    if (!transEl) return;
    const words = String(token || '').split(/\s+/).filter(Boolean);
    transEl.querySelectorAll('.vm-word.vm-current').forEach(el => {
      el.classList.remove('vm-current');
      el.classList.add('vm-past');
    });
    for (const w of words) {
      const span = document.createElement('span');
      span.className = 'vm-word vm-current';
      span.textContent = w + ' ';
      transEl.appendChild(span);
    }
    transEl.scrollTop = transEl.scrollHeight;
  }

  function finalizeKaraoke() {
    transEl?.querySelectorAll('.vm-word.vm-current').forEach(el => {
      el.classList.remove('vm-current');
      el.classList.add('vm-past');
    });
  }

  function ensureAudioCtx() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.7;
      analyserBuf = new Uint8Array(analyser.frequencyBinCount);
      analyser.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function connectAudioElement(audioEl) {
    try {
      ensureAudioCtx();
      if (audioEl._vmConnected) return;
      audioCtx.createMediaElementSource(audioEl).connect(analyser);
      audioEl._vmConnected = true;
    } catch(e) { console.warn('[VoiceMode] audio analyser:', e); }
  }

  /**
   * Conecta o stream do microfone ao analyser de visualização.
   * IMPORTANTE: micAnalyser NÃO conecta ao destination (evita loopback nos alto-falantes).
   * Passa por um GainNode cujo valor vem de state.micSens (0.5–3.0) — a sensibilidade
   * ajustada nas Configurações → Voz afeta o volume "enxergado" pelo orb.
   */
  function connectMicStream(stream) {
    try {
      ensureAudioCtx();
      micStreamRef = stream;
      if (!micAnalyser) {
        micAnalyser = audioCtx.createAnalyser();
        micAnalyser.fftSize = 256;
        micAnalyser.smoothingTimeConstant = 0.6;
        micBuf = new Uint8Array(micAnalyser.frequencyBinCount);
      }
      if (!micGain) {
        micGain = audioCtx.createGain();
        micGain.gain.value = Number(window.micGainValue) || 1.0;
      }
      micSource = audioCtx.createMediaStreamSource(stream);
      micSource.connect(micGain);
      micGain.connect(micAnalyser);
      // sem micAnalyser.connect(audioCtx.destination) — sem loopback
    } catch(e) { console.warn('[VoiceMode] mic analyser:', e); }
  }

  function unlockAudio() {
    try { ensureAudioCtx(); } catch { /* ok */ }
  }

  /**
   * Cleanup completo de áudio — chamado pelo close().
   * Encerra streams, desconecta nós e fecha o AudioContext (libera o dispositivo).
   */
  function disconnectAudio() {
    try { micStreamRef?.getTracks().forEach(t => t.stop()); } catch { /* ok */ }
    micStreamRef = null;
    try { micSource?.disconnect(); } catch { /* ok */ }
    try { micGain?.disconnect(); } catch { /* ok */ }
    micSource = null; micGain = null;
    micAnalyser = null; micBuf = null;
    targetVolume = 0; volume = 0;
    try {
      if (audioCtx && audioCtx.state !== 'closed') {
        // analyser do TTS fica conectado ao destination: só fecha se não houver áudio tocando
        if (!_hasActiveAudio()) audioCtx.close().catch(() => {});
      }
    } catch { /* ok */ }
    if (!_hasActiveAudio()) { audioCtx = null; analyser = null; analyserBuf = null; }
  }

  function _hasActiveAudio() {
    try { return audioCtx && audioCtx.state === 'running' && audioCtx.destination; }
    catch { return false; }
  }

  document.addEventListener('click', unlockAudio, { passive: true });
  document.addEventListener('keydown', unlockAudio, { passive: true });
  document.addEventListener('touchstart', unlockAudio, { passive: true });

  function setHint(text) {
    if (hintEl) hintEl.textContent = text || '';
  }

  function showConfirm(show = true) {
    if (!confirmBtn) return;
    confirmBtn.classList.toggle('has-text', Boolean(show));
    confirmBtn.disabled = !show;
  }

  function open() {
    if (!overlay) return;
    overlay.classList.remove('vm-closing');   // cancela fade-out pendente
    overlay.classList.remove('vm-hidden');
    unlockAudio();
    initThree();
    loadGLB();
    resizeCanvas();
    syncDuplexBadge();
    const duplex = window.SamuelDuplex?.get?.();
    if (duplex?.active) {
      // Sessão duplex: escuta é contínua — copy diferente
      setState('listening');
      setTranscript(duplex.enabled ? 'Ouvindo... apenas fale.' : 'Escuta pausada — clique no mic para retomar.');
      setHint(duplex.enabled ? 'Voz contínua ativa — fale por cima para me interromper.' : 'Clique no mic para retomar a escuta.');
    } else {
      setState('idle');
      setTranscript('Toque no microfone para falar');
      setHint('Toque no microfone, fale e tecle Enter para enviar');
    }
    showConfirm(false);
  }

  /**
   * Fecha o Voice Mode com fade-out visual e cleanup TOTAL de recursos.
   * FIX crítico: antes chamava disconnectAudio() que não existia (ReferenceError),
   * o que abortava o resto da função e deixava mic/rec/status vazando.
   */
  function close() {
    if (!overlay || overlay.classList.contains('vm-hidden')) return;

    // Feedback visual: fade-out antes de esconder
    overlay.classList.add('vm-closing');

    // Para mic/transcrição imediatamente (evita vazamento)
    window._voiceModeStopMic?.();

    window.setTimeout(() => {
      // Se open() foi chamado durante o fade-out (vm-closing removido), não esconde
      if (!overlay.classList.contains('vm-closing')) return;
      overlay.classList.remove('vm-closing');
      overlay.classList.add('vm-hidden');
      disconnectAudio();
      setState('idle');
      setTranscript('');
      setHint('');
      showConfirm(false);
      console.log('[VoiceMode] Fechado — recursos liberados.');
    }, 280);
  }

  if (micBtn) micBtn.addEventListener('click', () => {
    unlockAudio();
    // Sessão duplex ativa: o mic é contínuo — o botão só pausa/retoma a escuta
    const duplex = window.SamuelDuplex?.get?.();
    if (duplex?.active) {
      if (duplex.enabled) { duplex.pause();  setHint('Escuta pausada — clique para retomar.'); }
      else                { duplex.resume(); setHint('Ouvindo... pode falar.'); }
      return;
    }
    // Modo clássico: gravação com start/stop manual
    if (window._vmRec) {
      window._voiceModePauseMic?.();
    } else {
      window._voiceModeStartMic?.();
    }
  });

  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      unlockAudio();
      window._voiceModeConfirm?.();
    });
  }

  // ÚNICO handler de teclado do Voice Mode (Enter/ESC).
  // Antes havia um duplicado em app.js → _voiceModeConfirm disparava 2x por tecla.
  window.addEventListener('keydown', (e) => {
    if (!window.VoiceMode?.isOpen()) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      unlockAudio();
      window._voiceModeConfirm?.();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      window.interruptSamuel?.('voice_mode_close'); // para fala/geração e limpa fila
      close();
    }
  });

  if (exitBtn) exitBtn.addEventListener('click', close);
  document.getElementById('vmOpenBtn')?.addEventListener('click', () => {
    overlay?.classList.contains('vm-hidden') ? open() : close();
  });

  // ── Integração com a sessão duplex (VOZ CONTÍNUA) ──
  function syncDuplexBadge() {
    const duplex = window.SamuelDuplex?.get?.();
    if (duplexBadge) duplexBadge.classList.toggle('on', !!(duplex?.active));
  }

  // ── Painel de métricas de voz (TTFA, turnos, barge-ins) ──
  let metricsEl = null;
  function ensureMetricsPanel() {
    if (metricsEl || !overlay) return;
    metricsEl = document.createElement('div');
    metricsEl.className = 'vm-voice-metrics';
    overlay.appendChild(metricsEl);
  }

  function updateVoiceMetrics() {
    const m = window.__voiceMetrics;
    if (!m) return;
    ensureMetricsPanel();
    if (!metricsEl) return;
    const ttfas = m.ttfa || [];
    const last = ttfas.length ? ttfas[ttfas.length - 1] : null;
    const avg = ttfas.length ? Math.round(ttfas.reduce((a, b) => a + b, 0) / ttfas.length) : null;
    metricsEl.innerHTML =
      `<span>⚡ 1º áudio: <b>${last !== null ? last + 'ms' : '—'}</b></span>` +
      `<span>média: <b>${avg !== null ? avg + 'ms' : '—'}</b></span>` +
      `<span>🗣 turnos: <b>${m.turns || 0}</b></span>` +
      `<span>✋ interrupções: <b>${m.bargeIns || 0}</b></span>`;
    metricsEl.classList.add('on');
  }

  // Pulso visual quando o usuário interrompe o Samuel por voz
  window.addEventListener('samuel-barge-in', () => {
    if (!bargeEl) return;
    bargeEl.classList.remove('active');
    void bargeEl.offsetWidth; // reinicia a animação
    bargeEl.classList.add('active');
  });

  window.VoiceMode = {
    open,
    close,
    setState,
    setTranscript,
    setHint,
    showConfirm,
    connectAudioElement,
    connectMicStream,
    getMicGain: () => micGain,
    resetKaraoke,
    appendKaraokeToken,
    finalizeKaraoke,
    disconnectAudio,
    unlockAudio,
    syncDuplexBadge,
    updateVoiceMetrics,
    isOpen: () => overlay && !overlay.classList.contains('vm-hidden')
  };
  console.log('[VoiceMode] Pronto.');
})();

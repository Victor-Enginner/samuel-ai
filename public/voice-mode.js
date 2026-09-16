/**
 * SAMUEL AI — Voice Mode
 * Modo imersivo de conversa por voz com color_orb.glb
 *
 * Estados: idle → listening → thinking → speaking → idle
 * Audio: Web Audio API AnalyserNode para volume real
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

  let currentState = 'idle';
  let targetCfg    = { ...STATES.idle };
  let lerpCfg      = { ...STATES.idle };
  let volume       = 0;
  let targetVolume = 0;

  let audioCtx    = null;
  let analyser    = null;   // usado pelo TTS (conectado ao destination)
  let micAnalyser = null;   // usado pelo microfone (NÃO conectado ao destination)
  let analyserBuf = null;

  const overlay  = document.getElementById('vmOverlay');
  const canvas   = document.getElementById('vmCanvas');
  const dotEl    = document.getElementById('vmDot');
  const labelEl  = document.getElementById('vmLabel');
  const transEl    = document.getElementById('vmTranscript');
  const hintEl     = document.getElementById('vmHint');
  const exitBtn    = document.getElementById('vmExitBtn');
  const micBtn     = document.getElementById('vmMicBtn');
  const confirmBtn = document.getElementById('vmConfirmBtn');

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

    scene.add(buildAura());

    clock = new THREE.Clock();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    animate();
  }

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
      const buf = activeAnalyser === analyser ? analyserBuf : new Uint8Array(activeAnalyser.frequencyBinCount);
      activeAnalyser.getByteFrequencyData(buf);
      targetVolume = buf.reduce((a,b)=>a+b,0) / buf.length / 255;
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

    scene.traverse(obj => {
      if (!obj.userData.isAura) return;
      obj.material.uniforms.uTime.value      = t;
      obj.material.uniforms.uIntensity.value = 0.4 + volume * 1.2 + (currentState === 'thinking' ? 0.5 : 0);
      obj.material.uniforms.uColor.value.lerp(new THREE.Color(targetCfg.color), 0.03);
      obj.rotation.y = t * 0.02;
    });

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
    if (common < _lastWords.length) { transEl.innerHTML = ''; common = 0; }

    for (let i = common; i < words.length; i++) {
      const span = document.createElement('span');
      span.className = 'vm-word';
      span.textContent = words[i] + ' ';
      transEl.appendChild(span);
    }
    _lastWords = words;
    transEl.scrollTop = transEl.scrollHeight; // mantém as palavras novas visíveis embaixo
  }

  function connectAudioElement(audioEl) {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.7;
        analyserBuf = new Uint8Array(analyser.frequencyBinCount);
        analyser.connect(audioCtx.destination);
      }
      if (audioEl._vmConnected) return;
      audioCtx.createMediaElementSource(audioEl).connect(analyser);
      audioEl._vmConnected = true;
    } catch(e) { console.warn('[VoiceMode] audio analyser:', e); }
  }

  function connectMicStream(stream) {
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        // analyser do TTS precisa de destination para o áudio sair
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        analyserBuf = new Uint8Array(analyser.frequencyBinCount);
        analyser.connect(audioCtx.destination);
      }
      // micAnalyser separado: apenas para leitura de amplitude (visualização)
      // NÃO conecta ao destination — evita o loopback do microfone nos alto-falantes
      if (!micAnalyser) {
        micAnalyser = audioCtx.createAnalyser();
        micAnalyser.fftSize = 256;
        micAnalyser.smoothingTimeConstant = 0.6;
        // sem micAnalyser.connect(audioCtx.destination)
      }
      audioCtx.createMediaStreamSource(stream).connect(micAnalyser);
    } catch(e) { console.warn('[VoiceMode] mic analyser:', e); }
  }

  function unlockAudio() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.7;
        analyserBuf = new Uint8Array(analyser.frequencyBinCount);
        analyser.connect(audioCtx.destination);
      } catch { /* ok */ }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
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
    unlockAudio();
    initThree();
    loadGLB();
    overlay.classList.remove('vm-hidden');
    resizeCanvas();
    setState('idle');
    setTranscript('Toque no microfone para falar');
    setHint('Toque no microfone, fale e tecle Enter para enviar');
    showConfirm(false);
  }

  function close() {
    if (!overlay) return;
    window._voiceModeStopMic?.(); // para o mic e limpa texto pendente (evita vazamento)
    overlay.classList.add('vm-hidden');
    disconnectAudio();
    setState('idle');
    setTranscript('');
    setHint('');
    showConfirm(false);
  }

  if (micBtn) micBtn.addEventListener('click', () => {
    unlockAudio();
    // Se já está gravando/ouvindo, aciona pausa/stop para poder revisar o texto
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

  // Tecla Enter no Modo Imersivo para confirmar envio
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && window.VoiceMode?.isOpen()) {
      e.preventDefault();
      unlockAudio();
      window._voiceModeConfirm?.();
    }
  });

  if (exitBtn) exitBtn.addEventListener('click', close);
  document.getElementById('vmOpenBtn')?.addEventListener('click', () => {
    overlay?.classList.contains('vm-hidden') ? open() : close();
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
    disconnectAudio,
    unlockAudio,
    isOpen: () => overlay && !overlay.classList.contains('vm-hidden')
  };
  console.log('[VoiceMode] Pronto.');
})();

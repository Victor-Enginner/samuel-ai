/**
 * Fundo "Universo Estelar" — estrelas ESTÁTICAS + cor reativa ao ciclo do Samuel.
 *
 * As estrelas são geradas uma vez e NÃO se movem. A única coisa que muda é a COR
 * do universo conforme o estado (azul=ocioso, verde=ouvindo, roxo=processando,
 * laranja=respondendo). A transição de cor roda um fade curto (~0.4s) e PARA — em
 * repouso o custo de CPU é ZERO (nenhum loop ativo). Leve para hardware modesto.
 *
 * Desligável pelo toggle na aba Aparência (localStorage 'cellsBg').
 */
(function () {
  'use strict';

  const PREF_KEY = 'cellsBg';

  const canvas = document.createElement('canvas');
  canvas.id = 'cellsCanvas';
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    zIndex: '0', pointerEvents: 'none',
  });
  const grid = document.querySelector('.grid-bg');
  (grid?.parentNode || document.body).insertBefore(canvas, grid ? grid.nextSibling : document.body.firstChild);

  const ctx = canvas.getContext('2d', { alpha: true });
  let W = 0, H = 0, DPR = 1;
  let stars = [];

  // Cores por estado (mesmas do modo imersivo)
  const STATE_COLORS = {
    idle:      [60, 110, 235],   // azul — imensidão (repouso)
    listening: [0, 230, 140],    // verde — OUVINDO
    thinking:  [168, 90, 250],   // roxo — PROCESSANDO
    speaking:  [255, 140, 30],   // laranja — RESPONDENDO
  };
  let _state  = 'idle';
  let _cur    = STATE_COLORS.idle.slice();   // cor atual (faz fade)
  let _target = STATE_COLORS.idle.slice();   // cor alvo
  let _raf    = null;

  function isEnabled() { return localStorage.getItem(PREF_KEY) !== 'off'; }

  function starCount() {
    const area = window.innerWidth * window.innerHeight;
    return Math.min(window.innerWidth < 760 ? 260 : 650, Math.round(area / 3000));
  }

  // Gera as estrelas UMA vez (posições fixas; só recria ao redimensionar)
  function genStars() {
    W = window.innerWidth; H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * DPR; canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const n = starCount();
    stars = new Array(n);
    for (let i = 0; i < n; i++) {
      const big = Math.random() < 0.10;
      stars[i] = {
        x: Math.random() * W, y: Math.random() * H, big,
        r: big ? 1.2 + Math.random() * 1.8 : 0.4 + Math.random() * 0.9,
        a: big ? 0.7 + Math.random() * 0.3 : 0.25 + Math.random() * 0.5,
        // ~55% brancas (estrelas), o resto pega o tom do estado (ambiência)
        white: Math.random() < 0.55,
      };
    }
  }

  // Desenha o céu com a cor atual (_cur)
  function draw() {
    if (!stars.length) return;
    const sr = _cur[0] | 0, sg = _cur[1] | 0, sb = _cur[2] | 0;
    ctx.clearRect(0, 0, W, H);

    // Nebulosas profundas (tom do estado, bem escuro/suave → sensação de espaço)
    const nb = `${(sr * 0.45) | 0}, ${(sg * 0.45) | 0}, ${(sb * 0.55) | 0}`;
    const maxR = Math.max(W, H);
    const nebs = [[0.22, 0.28, 0.55], [0.82, 0.70, 0.50], [0.55, 0.95, 0.45]];
    for (const [px, py, rr] of nebs) {
      const x = W * px, y = H * py, r = maxR * rr;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${nb}, 0.16)`);
      g.addColorStop(0.5, `rgba(${nb}, 0.05)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // Estrelas (brancas fixas + coloridas com o tom do estado)
    for (const s of stars) {
      const col = s.white ? '215,228,255' : `${sr},${sg},${sb}`;
      if (s.big) {
        const glow = s.r * 5;
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glow);
        g.addColorStop(0, `rgba(${col}, ${s.a * 0.5})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(s.x, s.y, glow, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = `rgba(${col}, ${s.a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Fade de cor: roda só enquanto está mudando, depois PARA (zero CPU em repouso)
  function _tick() {
    let done = true;
    for (let i = 0; i < 3; i++) {
      const d = _target[i] - _cur[i];
      if (Math.abs(d) > 1) { _cur[i] += d * 0.12; done = false; }
      else _cur[i] = _target[i];
    }
    draw();
    _raf = done ? null : requestAnimationFrame(_tick);
  }
  function _transitionTo(rgb) {
    _target = rgb.slice();
    if (!_raf && isEnabled()) _raf = requestAnimationFrame(_tick);
  }

  // Redesenha só ao redimensionar (debounced)
  let _resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => { if (isEnabled()) { genStars(); draw(); } }, 200);
  });

  // API pública
  window.cellsBg = {
    setEnabled(on) {
      localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
      if (on) { canvas.style.display = 'block'; genStars(); draw(); }
      else    { if (_raf) cancelAnimationFrame(_raf); _raf = null; canvas.style.display = 'none'; ctx.clearRect(0, 0, W, H); }
    },
    // Estado do ciclo: 'idle' | 'listening' | 'thinking' | 'speaking'
    setState(s) {
      if (!(s in STATE_COLORS) || s === _state) return;
      _state = s;
      _transitionTo(STATE_COLORS[s]);
    },
    isEnabled,
    refreshColor() { /* cor vem do estado, não do accent */ },
  };

  // Init
  if (isEnabled()) { genStars(); draw(); }
  else canvas.style.display = 'none';
})();

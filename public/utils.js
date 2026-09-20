/**
 * SAMUEL AI — Utils compartilhados
 * Funções utilitárias puras usadas por app.js, voice-mode.js e service-worker.
 * Carregado antes de app.js (ver index.html).
 */
(function () {
  'use strict';

  /** Adia a execução até que `ms` passe sem novas chamadas. */
  function debounce(fn, ms = 250) {
    let t = null;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  /** Limita a execução a 1x por `ms` (ideal para resize/scroll). */
  function throttle(fn, ms = 100) {
    let last = 0, timer = null;
    return function (...args) {
      const now = Date.now();
      const rest = ms - (now - last);
      if (rest <= 0) { last = now; fn.apply(this, args); }
      else if (!timer) {
        timer = setTimeout(() => { last = Date.now(); timer = null; fn.apply(this, args); }, rest);
      }
    };
  }

  /** Restringe `v` ao intervalo [min, max]. */
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  /** Escapa HTML para inserção segura via innerHTML. */
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  /** Tempo relativo em pt-BR: "agora", "há 2 min", "há 3 h", "há 5 d". */
  function timeAgo(ts) {
    const diff = Math.max(0, Date.now() - Number(ts || 0)) / 1000;
    if (diff < 60) return 'agora';
    if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
    return `há ${Math.floor(diff / 86400)} d`;
  }

  window.Utils = { debounce, throttle, clamp, escapeHtml, timeAgo };
  console.log('[Utils] Pronto.');
})();

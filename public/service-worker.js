/**
 * SAMUEL AI — Service Worker
 * Cache-first para assets estáticos (CSS/JS/modelo 3D), network-only para /api.
 * Bump de versão: altere CACHE_VERSION para invalidar o cache de todos os clientes.
 */
'use strict';

const CACHE_VERSION = 'samuel-ai-v3';

const CORE_ASSETS = [
  '/',
  '/index.html',
  '/status.html',
  '/style.css',
  '/app.js',
  '/voice-mode.js',
  '/particles.js',
  '/sfx.js',
  '/utils.js',
  '/assets/models/color_orb.glb',
];

// CDNs (Three.js + GLTFLoader): stale-while-revalidate (resposta opaca é aceitável)
const CDN_RE = /cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((a) => cache.add(a))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  } catch (err) {
    const fallback = await cache.match('/index.html');
    if (fallback) return fallback;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_VERSION);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => { if (res.ok || res.type === 'opaque') cache.put(request, res.clone()); return res; })
    .catch(() => hit);
  return hit || network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // API e WebSocket: sempre rede (nunca cachear dados dinâmicos)
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  // CDNs conhecidos: stale-while-revalidate
  if (url.origin !== self.location.origin) {
    if (CDN_RE.test(url.href)) event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Assets estáticos do próprio origin: cache-first
  const isStatic =
    CORE_ASSETS.includes(url.pathname) ||
    /\.(css|js|mjs|glb|gltf|png|jpg|jpeg|svg|webp|ico|woff2?|ttf|mp3)$/.test(url.pathname);

  if (isStatic) event.respondWith(cacheFirst(request));
});

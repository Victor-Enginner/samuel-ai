import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * Por que este layout de build?
 *  - O servidor do Samuel (src/server.js) serve `public/` na mão e QUEBRA em URLs de diretório
 *    (`/holo/` → readFileSync de pasta → EISDIR). Então a entrada é um arquivo: `/holo.html`.
 *  - Os assets vão para `public/holo/*` (assetsDir), o HTML para `public/holo.html`.
 *  - Mesma origem do backend = o cookie de auth e a allowlist de Origin do WebSocket funcionam sem config.
 *  - emptyOutDir=false: NUNCA limpar `public/` (tem o frontend atual). Quem limpa é scripts/clean.mjs, só `public/holo`.
 */
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  base: '/',
  build: {
    outDir: '../public',
    emptyOutDir: false,
    assetsDir: 'holo',
    chunkSizeWarningLimit: 1600, // three.js sozinho passa de 700 kB; é esperado
    rollupOptions: {
      input: fileURLToPath(new URL('./holo.html', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Em dev o WS do backend (5070) rejeita Origin ≠ sua allowlist. O proxy reescreve o Origin,
      // então não precisa mexer em SAMUEL_ALLOWED_ORIGINS. (Faça login em localhost:5070 antes: o cookie vale p/ todas as portas.)
      '/samuel-ws': {
        target: 'ws://localhost:5070',
        ws: true,
        rewrite: (p: string) => p.replace(/^\/samuel-ws\/?/, '/'),
        configure: (proxy: { on: (ev: string, cb: (req: { setHeader: (k: string, v: string) => void }) => void) => void }) => {
          proxy.on('proxyReqWs', (req) => req.setHeader('origin', 'http://localhost:5070'));
        },
      },
    },
  },
});

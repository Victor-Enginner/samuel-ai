import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fontes locais (sem CDN): o Samuel é local-first. Só os subsets latin (cobre PT-BR) e os pesos usados.
import '@fontsource/orbitron/latin-500.css';
import '@fontsource/orbitron/latin-700.css';
import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

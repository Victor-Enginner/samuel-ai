/**
 * App — liga as camadas: Rede (WS) → Store/Áudio → Holograma → HUD.
 * Estratégia de fallback: sem WebGL2, ou se o Canvas quebrar/perder contexto, entra o FallbackFace (CSS).
 * O resto (chat, voz, painéis) não depende do WebGL, então o Samuel continua 100% utilizável.
 */
import { Component, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CyberpunkHUD } from './ui/CyberpunkHUD.tsx';
import { FallbackFace } from './ui/FallbackFace.tsx';
import { SamuelHologram } from './hologram/SamuelHologram.tsx';
import { webgl2Supported } from './ui/webgl.ts';
import { connectSocket, disconnectSocket } from './net/samuelSocket.ts';
import { audioEngine } from './audio/audioEngine.ts';
import { samuel } from './state/SamuelState.ts';

/** Erro de render dentro do Canvas (shader que não compila, GPU sem suporte) → troca pelo fallback. */
class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: Error) {
    samuel().log('error', `holograma indisponível: ${err.message.slice(0, 120)}`);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function App() {
  const [webgl] = useState(() => webgl2Supported());
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    connectSocket();
    // "falando" = fonte de verdade é o motor de áudio (enfileirado/tocando), não o WS.
    const off = audioEngine.onPlaybackChange((playing) => samuel().setSignal('speaking', playing));
    return () => {
      off();
      disconnectSocket();
    };
  }, []);

  const useFallback = !webgl || contextLost;
  return (
    <CyberpunkHUD>
      {useFallback ? (
        <FallbackFace />
      ) : (
        <Boundary fallback={<FallbackFace />}>
          <SamuelHologram onFail={() => setContextLost(true)} />
        </Boundary>
      )}
    </CyberpunkHUD>
  );
}

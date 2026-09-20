/**
 * <SamuelHologram /> — busto holográfico do Samuel (R3F).
 *
 * Composição da cena (de trás p/ frente): névoa de fundo → piso neon → feixe/anel do projetor →
 * partículas → BUSTO (corpo holográfico + olhos + núcleo de magma) → pós-processamento.
 *
 * Quem manda em tudo é o `VisualDriver`: 1x por frame amostra o áudio, interpola os parâmetros do estado atual
 * e copia para os uniforms. Os filhos só leem. Isso mantém React fora do caminho quente (60 FPS).
 */
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import { buildBust } from './buildBust.ts';
import { createHologramMaterial, holoUniforms, syncHologramUniforms } from './HologramMaterial.ts';
import { Eyes } from './Eyes.tsx';
import { ChestCore } from './ChestCore.tsx';
import { Particles } from './Particles.tsx';
import { Environment, FLOOR_Y } from './Environment.tsx';
import { Effects } from './Effects.tsx';
import { RobotBust } from '../robot/RobotBust.tsx';
import { HumanoidBust } from '../robot/HumanoidBust.tsx';

/** ?head=visor volta à cabeça antiga (viseira de LEDs); o padrão é o androide de rosto humanoide. */
const OLD_VISOR = typeof location !== 'undefined' && new URLSearchParams(location.search).get('head') === 'visor';
import { stepVisual, visual } from './visual.ts';
import { useAudioReactive } from '../audio/useAudioReactive.ts';
import { samuel, useSamuelStore } from '../state/SamuelState.ts';
import type { Quality } from '../state/SamuelState.ts';

const BUST_SCALE = 0.58;
const BUST_Y = 0.55;

const TIERS: Record<Quality, { dpr: [number, number]; particles: number; reflection: boolean }> = {
  high: { dpr: [1, 2], particles: 1600, reflection: true },
  medium: { dpr: [1, 1.5], particles: 800, reflection: true },
  low: { dpr: [1, 1], particles: 300, reflection: false },
};

function Scene({ quality }: { quality: Quality }) {
  const look = useSamuelStore((s) => s.look);
  const bust = useMemo(() => buildBust(), []);
  const body = useMemo(() => createHologramMaterial(1), []);
  const mirror = useMemo(() => createHologramMaterial(0.32), []);
  const group = useRef<THREE.Group>(null);
  const reflection = useRef<THREE.Mesh>(null);

  // Posições do modelo → uniforms (constantes; só precisam ir uma vez).
  useEffect(() => {
    holoUniforms.uCorePos.value.copy(bust.corePos);
    holoUniforms.uEyeL.value.copy(bust.eyeL);
    holoUniforms.uEyeR.value.copy(bust.eyeR);
    holoUniforms.uBottomY.value = bust.bottomY;
    return () => {
      bust.geometry.dispose();
      body.dispose();
      mirror.dispose();
    };
  }, [bust, body, mirror]);

  // Ordem por frame (prioridade menor roda antes): áudio (-20) → visual/uniforms (-10) → filhos (0) → composer (1).
  useAudioReactive();
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1); // aba em background/travada não pode "explodir" a integração
    const { mode, power } = samuel();
    stepVisual(dt, mode, power);
    syncHologramUniforms();
    if (power === 'shutdown' && visual.revealT === 0) samuel().setPower('off');

    // O robô é mais alto que o busto: a câmera mira mais alto p/ enquadrar cabeça + pedestal.
    // androide: câmera mais perto, enquadra cabeça + ombros (o rosto é o protagonista)
    if (look === 'robot' && !OLD_VISOR) {
      state.camera.position.set(0, 0.36, 5.0);
      state.camera.lookAt(0, 0.34, 0);
    } else state.camera.lookAt(0, look === 'robot' ? -0.12 : -0.32, 0);

    // Balanço suave + paralaxe do mouse: dá a sensação de volume/presença 3D.
    const t = visual.time;
    const g = group.current;
    if (g) {
      g.rotation.y = Math.sin(t * 0.31) * 0.07 + state.pointer.x * 0.16;
      g.rotation.x = Math.sin(t * 0.23) * 0.02 - state.pointer.y * 0.06;
      g.position.y = BUST_Y + Math.sin(t * 0.8) * 0.02;
    }
    const r = reflection.current;
    if (r && g) {
      r.rotation.y = g.rotation.y;
      r.rotation.x = -g.rotation.x;
      r.position.y = 2 * FLOOR_Y - g.position.y;
    }
  }, -10);

  return (
    <>
      <color attach="background" args={['#04010a']} />
      <Environment />
      <Particles count={TIERS[quality].particles} />

      {look === 'robot' && (OLD_VISOR ? <RobotBust /> : <HumanoidBust />)}

      {look === 'hologram' && (
        <group ref={group} position={[0, BUST_Y, 0]} scale={BUST_SCALE}>
          <mesh geometry={bust.geometry} material={body} frustumCulled={false} renderOrder={2} />
          <Eyes left={bust.eyeL} right={bust.eyeR} />
          <ChestCore position={bust.corePos} />
        </group>
      )}

      {look === 'hologram' && TIERS[quality].reflection && (
        // Reflexo no chão: o mesmo corpo espelhado no plano do piso, bem mais fraco.
        <mesh ref={reflection} geometry={bust.geometry} material={mirror} scale={[BUST_SCALE, -BUST_SCALE, BUST_SCALE]} position={[0, 2 * FLOOR_Y - BUST_Y, 0]} frustumCulled={false} renderOrder={0} />
      )}

      <Effects quality={quality} look={look} />
    </>
  );
}

export function SamuelHologram({ className, onFail }: { className?: string; onFail?: () => void }) {
  const quality = useSamuelStore((s) => s.quality);
  const setQuality = useSamuelStore((s) => s.setQuality);
  const tier = TIERS[quality];

  // Auto-degradação: se o FPS cair de forma sustentada, desce um degrau (nunca sobe sozinho → sem flapping).
  const downgrade = () => {
    const q = samuel().quality;
    if (q === 'high') setQuality('medium');
    else if (q === 'medium') setQuality('low');
  };

  return (
    <Canvas
      className={className}
      dpr={tier.dpr}
      camera={{ position: [0, 0.05, 6.4], fov: 34, near: 0.1, far: 60 }}
      gl={{ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false }}
      onCreated={({ gl, camera }) => {
        camera.lookAt(0, -0.32, 0);
        // Perda de contexto (driver reset, GPU ocupada): avisa o pai p/ trocar pelo fallback 2D.
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          onFail?.();
        });
      }}
    >
      <PerformanceMonitor onDecline={downgrade} flipflops={2} />
      <Scene quality={quality} />
    </Canvas>
  );
}

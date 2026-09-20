/**
 * Effects — pós-processamento. Ordem importa: Bloom primeiro (só pixels acima do threshold "vazam" luz:
 * olhos e núcleo, não o corpo), depois aberração cromática, ruído de película e vinheta.
 * Intensidade do bloom e offset da aberração são reativos (visual.bloom / visual.aberration) e mudam
 * por ref dentro do useFrame — sem re-render de React.
 */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Bloom, ChromaticAberration, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import type { BloomEffect, ChromaticAberrationEffect } from 'postprocessing';
import * as THREE from 'three';
import { visual } from './visual.ts';
import type { Look, Quality } from '../state/SamuelState.ts';
import { SHELL_WHITE } from '../robot/humanoidMaterials.ts';

export function Effects({ quality, look }: { quality: Quality; look: Look }) {
  const bloom = useRef<BloomEffect>(null);
  const ca = useRef<ChromaticAberrationEffect>(null);
  const caOffset = useMemo(() => new THREE.Vector2(0.001, 0.001), []);
  const full = quality !== 'low';

  useFrame(() => {
    if (bloom.current) bloom.current.intensity = visual.bloom;
    if (ca.current) ca.current.offset.set(visual.aberration, visual.aberration * 0.6);
  });

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {/* Materiais PBR do robô têm faixa dinâmica alta (reflexos > 1): sem tone mapping clipariam em branco.
          Só no look 'robot' — o holograma foi calibrado sem ele. */}
      <Bloom ref={bloom} mipmapBlur intensity={1} luminanceThreshold={look === 'robot' && SHELL_WHITE ? 1.0 : 0.62} luminanceSmoothing={0.22} radius={0.75} />
      {look === 'robot' ? <ToneMapping mode={ToneMappingMode.ACES_FILMIC} /> : <></>}
      {full ? <ChromaticAberration ref={ca} offset={caOffset} radialModulation modulationOffset={0.25} /> : <></>}
      {/* ADD + premultiply: grão só onde há luz. SOFT_LIGHT NÃO serve: é definido p/ [0,1] e vira ruído
          colorido (ciano) em pixels HDR > 1, como o núcleo e o anel do projetor. */}
      {full ? <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.06} /> : <></>}
      {full ? <Vignette offset={0.28} darkness={0.85} /> : <></>}
    </EffectComposer>
  );
}

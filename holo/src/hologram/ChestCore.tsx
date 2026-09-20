/**
 * ChestCore — o "pulso magnético" no peito: 3 camadas, todas movidas por `visual.core`
 * (que em "falando" = waveform da voz, em "ouvindo" = microfone):
 *   1. esfera de magma (core.frag)      → superfície viva, veias quentes
 *   2. halo (1 ponto grande aditivo)     → brilho volumétrico que "respira" em volta
 *   3. anel/ondas magnéticas (ring.frag) → ondas que saem do peito a cada pulso
 */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import coreVert from '../shaders/core.vert?raw';
import coreFrag from '../shaders/core.frag?raw';
import haloVert from '../shaders/halo.vert?raw';
import haloFrag from '../shaders/halo.frag?raw';
import quadVert from '../shaders/quad.vert?raw';
import ringFrag from '../shaders/ring.frag?raw';
import { visual } from './visual.ts';
import { audioBus } from '../audio/levels.ts';

export function ChestCore({ position }: { position: THREE.Vector3 }) {
  const m = useMemo(() => {
    const core = new THREE.ShaderMaterial({
      vertexShader: coreVert,
      fragmentShader: coreFrag,
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    });
    const halo = new THREE.ShaderMaterial({
      vertexShader: haloVert,
      fragmentShader: haloFrag,
      uniforms: {
        uSize: { value: 760 },
        uPixelRatio: { value: 1 },
        uPulse: { value: 0 },
        uColor: { value: new THREE.Color('#ff2410') },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: ringFrag,
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uWave: { value: 0 },
        uColor: { value: new THREE.Color('#ff3a2a') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { core, halo, ring };
  }, []);

  const sphere = useMemo(() => new THREE.SphereGeometry(0.21, 48, 32), []);
  const point = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
    return g;
  }, []);
  const plane = useMemo(() => new THREE.PlaneGeometry(1.5, 1.5), []);

  useFrame((state) => {
    const k = visual.reveal; // núcleo acende com a materialização
    const pulse = visual.core * k;
    m.core.uniforms.uTime.value = visual.time;
    m.core.uniforms.uPulse.value = pulse;
    m.halo.uniforms.uPulse.value = pulse;
    m.halo.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    m.ring.uniforms.uTime.value = visual.time;
    m.ring.uniforms.uPulse.value = audioBus.level * k;
    m.ring.uniforms.uWave.value = visual.p.wave * k;
  });

  return (
    <group position={position}>
      <mesh geometry={sphere} material={m.core} frustumCulled={false} />
      <points geometry={point} material={m.halo} renderOrder={6} frustumCulled={false} />
      <mesh geometry={plane} material={m.ring} position={[0, 0, 0.2]} renderOrder={4} frustumCulled={false} />
    </group>
  );
}

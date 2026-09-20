/**
 * Particles — poeira holográfica volumétrica. Toda a animação roda no vertex shader (particles.vert);
 * a CPU só escreve 6 uniforms por frame, então 1600 partículas custam ~nada.
 */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import vert from '../shaders/particles.vert?raw';
import frag from '../shaders/particles.frag?raw';
import { visual } from './visual.ts';
import { audioBus } from '../audio/levels.ts';

const CYAN = new THREE.Color('#19e6ff');

export function Particles({ count }: { count: number }) {
  const { geometry, material } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      // coluna ao redor do busto (raio 0.9–2.7), levemente achatada em Z
      const r = 0.9 + Math.random() * 1.8;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 6;
      pos[i * 3 + 2] = Math.sin(a) * r * 0.7 - 0.3;
      seed[i * 4] = Math.random();
      seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 1 },
        uConverge: { value: 0 },
        uLevel: { value: 0 },
        uPixelRatio: { value: 1 },
        uTarget: { value: new THREE.Vector3(0, 0.05, 0.4) }, // entre rosto e peito
        uColorA: { value: new THREE.Color() },
        uColorB: { value: CYAN },
        uAlpha: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { geometry: g, material: m };
  }, [count]);

  useFrame((state) => {
    const u = material.uniforms;
    u.uTime.value = visual.time;
    u.uSpeed.value = visual.particleSpeed;
    u.uConverge.value = visual.converge;
    u.uLevel.value = audioBus.level;
    u.uPixelRatio.value = state.gl.getPixelRatio();
    u.uColorA.value.copy(visual.tint);
    u.uAlpha.value = visual.reveal; // partículas surgem junto do holograma
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={1} />;
}

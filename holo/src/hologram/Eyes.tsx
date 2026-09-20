/**
 * Eyes — olhos vermelhos emissivos. Dois quads aditivos com shader próprio (eye.frag) sobre a pele.
 * Brilho > 1.0 → passa do threshold do Bloom → "vaza" luz. Pupila/pálpebra/olhar vêm de `visual`.
 */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import vert from '../shaders/quad.vert?raw';
import frag from '../shaders/eye.frag?raw';
import { visual } from './visual.ts';

interface Props {
  left: THREE.Vector3;
  right: THREE.Vector3;
}

export function Eyes({ left, right }: Props) {
  // Uniforms compartilhados pelos dois olhos (mesmo estado emocional; só a posição muda).
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: {
          uIntensity: { value: 0 },
          uOpen: { value: 0.5 },
          uPupil: { value: 0.5 },
          uGaze: { value: new THREE.Vector2() },
          uColor: { value: new THREE.Color('#ff1420') },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  const geometry = useMemo(() => new THREE.PlaneGeometry(0.34, 0.19), []);

  useFrame(() => {
    const u = material.uniforms;
    u.uIntensity.value = visual.eyeIntensity * visual.reveal; // olhos "acendem" junto com a materialização
    u.uOpen.value = visual.eyeOpen;
    u.uPupil.value = visual.pupil;
    u.uGaze.value.set(visual.gazeX, visual.gazeY);
  });

  return (
    <>
      <mesh geometry={geometry} material={material} position={left} renderOrder={5} frustumCulled={false} />
      <mesh geometry={geometry} material={material} position={right} renderOrder={5} frustumCulled={false} />
    </>
  );
}

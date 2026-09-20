/**
 * Environment — o "set" cyberpunk: névoa de fundo, piso com grade neon + ondas, base do projetor e feixe.
 * Tudo procedural (sem texturas de arquivo): nada para baixar, nada para o cache invalidar.
 */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import quadVert from '../shaders/quad.vert?raw';
import backdropFrag from '../shaders/backdrop.frag?raw';
import floorVert from '../shaders/floor.vert?raw';
import floorFrag from '../shaders/floor.frag?raw';
import { visual } from './visual.ts';
import { audioBus } from '../audio/levels.ts';

export const FLOOR_Y = -1.6;

/** Textura 1×64 de gradiente vertical (alfa) para o feixe do projetor. */
function beamAlphaMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#000'); // topo (perto do busto): some
  g.addColorStop(1, '#fff'); // base (no anel): forte
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1, 64);
  return new THREE.CanvasTexture(c);
}

export function Environment() {
  const m = useMemo(() => {
    const backdrop = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: backdropFrag,
      uniforms: { uTint: { value: new THREE.Color() }, uLevel: { value: 0 }, uAlpha: { value: 0 } },
      depthWrite: false,
      depthTest: false,
    });
    const floor = new THREE.ShaderMaterial({
      vertexShader: floorVert,
      fragmentShader: floorFrag,
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: 0 },
        uWave: { value: 0 },
        uMajor: { value: new THREE.Color('#ff2bd6') },
        uMinor: { value: new THREE.Color('#19e6ff') },
        uGlow: { value: new THREE.Color('#ff2d55') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff2d55'),
      alphaMap: beamAlphaMap(),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // cor > 1 + toneMapped=false → passa do threshold do Bloom: o anel "queima"
    const ring = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 1.4), toneMapped: false, transparent: true, opacity: 0 });
    return { backdrop, floor, beam, ring };
  }, []);

  const geo = useMemo(
    () => ({
      plane: new THREE.PlaneGeometry(2, 2),
      floor: new THREE.PlaneGeometry(40, 40),
      beam: new THREE.CylinderGeometry(0.7, 1.05, 0.6, 64, 1, true),
      ring: new THREE.TorusGeometry(1.05, 0.012, 8, 128),
    }),
    [],
  );

  useFrame(() => {
    const k = visual.reveal;
    const b = m.backdrop.uniforms;
    b.uTint.value.copy(visual.tint);
    b.uLevel.value = audioBus.level;
    b.uAlpha.value = k;

    const f = m.floor.uniforms;
    f.uTime.value = visual.time;
    f.uLevel.value = audioBus.level * k;
    f.uWave.value = visual.p.wave * k;
    f.uGlow.value.copy(visual.tint);

    m.beam.opacity = 0.18 * k * (0.6 + audioBus.level * 0.8);
    m.beam.color.copy(visual.tint);
    m.ring.opacity = k;
  });

  return (
    <>
      {/* fundo: plano grande e distante atrás do busto (cobre o campo de visão; sem depth p/ nunca ocluir nada) */}
      <mesh geometry={geo.plane} material={m.backdrop} position={[0, 0.2, -7]} scale={[9, 6, 1]} renderOrder={-10} frustumCulled={false} />
      <mesh geometry={geo.floor} material={m.floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]} renderOrder={-5} frustumCulled={false} />
      <mesh geometry={geo.beam} material={m.beam} position={[0, FLOOR_Y + 0.3, 0]} renderOrder={0} frustumCulled={false} />
      <mesh geometry={geo.ring} material={m.ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y + 0.01, 0]} />
    </>
  );
}

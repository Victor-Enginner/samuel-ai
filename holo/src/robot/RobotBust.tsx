/**
 * RobotBust — o robô realista (PBR) com rosto-tela de LEDs. Vive dentro do <Canvas> do SamuelHologram.
 *
 * Por frame: expressão (store) → stepFace (interpola) → uniforms da viseira; luzes do peito seguem o pulso do
 * núcleo; leve balanço + paralaxe do mouse. Os materiais ficam escuros de propósito: o que brilha são LEDs,
 * o núcleo e as luzes de acento — o resto é reflexo do ambiente neon (drei <Environment> com lightformers,
 * gerado em runtime: nada para baixar).
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { buildRobot } from './buildRobot.ts';
import { createFaceMaterial, syncFaceUniforms } from './faceDisplay.ts';
import { stepFace } from './expressions.ts';
import { deriveExpression } from '../state/deriveExpression.ts';
import { samuel } from '../state/SamuelState.ts';
import { visual } from '../hologram/visual.ts';
import { ChestCore } from '../hologram/ChestCore.tsx';

import { FLOOR_Y } from '../hologram/Environment.tsx';

export const ROBOT_SCALE = 0.62;
/** O pedestal (base em y=-3.98 no espaço do robô) pousa exatamente no piso. */
export const ROBOT_Y = FLOOR_Y + 3.98 * ROBOT_SCALE;

const std = (color: number, roughness: number, metalness: number, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness, metalness, envMapIntensity: 1.3, ...extra });

const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });

export function RobotBust() {
  const r = useMemo(() => buildRobot(), []);
  const face = useMemo(() => createFaceMaterial(r.visorScale), [r]);
  const m = useMemo(
    () => ({
      helmet: std(0x08080a, 0.16, 0.3, { clearcoat: 1, clearcoatRoughness: 0.05 }),
      neck: std(0x0b0b0d, 0.95, 0.05),
      plate: std(0x4a4e58, 0.32, 0.8),
      dark: std(0x070708, 0.34, 0.5, { clearcoat: 0.4, envMapIntensity: 0.7 }),
      joint: std(0x050506, 0.3, 0.65, { clearcoat: 0.5, envMapIntensity: 0.55 }),
      arm: std(0x1f2126, 0.4, 0.7),
      lens: std(0x010204, 0.05, 0.2, { clearcoat: 1, envMapIntensity: 0.6 }),
      bezel: std(0x0a0a0c, 0.2, 0.9),
      stripGlow: glow(2.2, 2.6, 3.2),
      ringGlow: glow(3.2, 0.25, 1.4),
      accent: new THREE.MeshBasicMaterial({ color: new THREE.Color(), toneMapped: false }),
    }),
    [],
  );

  const group = useRef<THREE.Group>(null);
  const coreLight = useRef<THREE.PointLight>(null);

  useEffect(
    () => () => {
      Object.values(r).forEach((v) => v instanceof THREE.BufferGeometry && v.dispose());
      Object.values(m).forEach((v) => v.dispose());
      face.material.dispose();
    },
    [r, m, face],
  );

  useFrame((state, dt) => {
    const { mode, expression } = samuel();
    stepFace(Math.min(dt, 0.1), deriveExpression(mode, expression), mode);
    syncFaceUniforms(face.uniforms);

    m.accent.color.copy(visual.tint).multiplyScalar(2.2);
    if (coreLight.current) coreLight.current.intensity = 0.4 + visual.core * 2.2 * visual.reveal;

    const g = group.current;
    if (g) {
      const t = visual.time;
      g.rotation.y = Math.sin(t * 0.31) * 0.06 + state.pointer.x * 0.18;
      g.rotation.x = Math.sin(t * 0.23) * 0.015 - state.pointer.y * 0.05;
      g.position.y = ROBOT_Y + Math.sin(t * 0.8) * 0.012;
    }
  });

  const pf = r.plateFrontZ;
  return (
    <>
      {/* Ambiente neon p/ os reflexos (sem HDR externo): tiras magenta/ciano/vermelha + softbox de topo */}
      <Environment resolution={256} frames={1} background={false}>
        <Lightformer form="rect" intensity={1.1} color="#ffffff" position={[0, 6, 0]} scale={[8, 2, 1]} />
        <Lightformer form="rect" intensity={3.5} color="#ff2bd6" position={[-5, 1, -2.5]} rotation-y={Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={3.5} color="#19e6ff" position={[5, 1, -2.5]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={4} color="#ff2d55" position={[0, 0, -6]} scale={[10, 3, 1]} />
        <Lightformer form="circle" intensity={0.25} color="#ffffff" position={[0, -3, 3]} scale={4} />
      </Environment>
      <ambientLight intensity={0.12} />
      <directionalLight position={[-3, 2, 3]} intensity={1.1} color="#ff2bd6" />
      <directionalLight position={[3, 2, 3]} intensity={1.1} color="#19e6ff" />
      <directionalLight position={[0, 3, 5]} intensity={0.55} color="#ffffff" />

      <group ref={group} position={[0, ROBOT_Y, 0]} scale={ROBOT_SCALE}>
        {/* cabeça */}
        <mesh geometry={r.helmet} material={m.helmet} />
        <mesh geometry={r.visor} material={face.material} />
        {r.cameras.map((c, i) => (
          <group key={i} position={c.pos} quaternion={c.quat}>
            <mesh geometry={r.lens} material={m.lens} />
            <mesh geometry={r.bezel} material={m.bezel} scale={0.22} position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} />
          </group>
        ))}
        {r.strips.map((s, i) => (
          <mesh key={i} geometry={r.strip} material={m.stripGlow} position={s.pos} quaternion={s.quat} />
        ))}

        {/* pescoço + torso */}
        <mesh geometry={r.neck} material={m.neck} />
        <mesh geometry={r.bodyDark} material={m.dark} />
        <mesh geometry={r.plate} material={m.plate} />
        <mesh position={[0, -1.64, pf - 0.02]} material={m.accent}>
          <boxGeometry args={[0.5, 0.022, 0.03]} />
        </mesh>

        {/* ombros + braços */}
        {[-1, 1].map((sg) => (
          <group key={sg}>
            <mesh geometry={r.shoulder} material={m.joint} position={[sg * 1.62, -2.02, 0]} />
            <mesh geometry={r.cap} material={m.dark} position={[sg * 2.06, -2.02, 0]} />
            <mesh material={m.accent} position={[sg * 2.11, -2.02, 0.05]}>
              <boxGeometry args={[0.02, 0.03, 0.16]} />
            </mesh>
            <mesh geometry={r.arm} material={m.arm} position={[sg * 1.86, -3.05, 0]} rotation={[0, 0, sg * 0.1]} />
          </group>
        ))}

        {/* núcleo de magma no peito (o "logo" do Samuel) com aro metálico */}
        <mesh geometry={r.bezel} material={m.bezel} position={[0, r.corePos.y, pf + 0.005]} />
        <ChestCore position={r.corePos} />
        <pointLight ref={coreLight} position={[0, r.corePos.y, pf + 0.5]} color="#ff2410" distance={3} decay={1.6} />

        {/* pedestal de projeção */}
        <mesh geometry={r.pedestal} material={m.dark} position={[0, -3.86, 0]} />
        <mesh geometry={r.pedestalRing} material={m.ringGlow} position={[0, -3.74, 0]} />
      </group>
    </>
  );
}

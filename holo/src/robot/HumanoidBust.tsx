/**
 * HumanoidBust — o androide sério: cabeça de rosto humanoide em grafite (olhos vermelhos brilhando em órbitas
 * fundas), pescoço mecânico com cabos, gola/ombros de placas e o núcleo de magma no peito.
 *
 * Reaproveita o sistema de expressões (expressions.ts): as MESMAS 12 expressões agora movem pálpebras, olhar,
 * cor dos olhos, mandíbula e a fenda-equalizador da boca. Torso/ombros/pedestal vêm do buildRobot.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { buildRobot } from './buildRobot.ts';
import { buildHumanoid } from './buildHumanoid.ts';
import { createHeadMaterial, createEyeMaterial, syncHeadUniforms, syncEyeUniforms, SHELL_WHITE } from './humanoidMaterials.ts';
import { stepFace } from './expressions.ts';
import { deriveExpression } from '../state/deriveExpression.ts';
import { samuel } from '../state/SamuelState.ts';
import { visual } from '../hologram/visual.ts';
import { ChestCore } from '../hologram/ChestCore.tsx';
import { FLOOR_Y } from '../hologram/Environment.tsx';

export const ROBOT_SCALE = 0.62;
export const ROBOT_Y = FLOOR_Y + 3.98 * ROBOT_SCALE;

const std = (color: number, roughness: number, metalness: number, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness, metalness, envMapIntensity: 1.4, ...extra });

export function HumanoidBust() {
  const body = useMemo(() => {
    const b = buildRobot();
    b.helmet.dispose(); // só usamos torso/ombros/pedestal do buildRobot; cabeça e viseira antigas não
    b.visor.dispose();
    return b;
  }, []);
  const h = useMemo(() => buildHumanoid(), []);
  const head = useMemo(() => createHeadMaterial(), []);
  const eyeL = useMemo(() => createEyeMaterial(-1), []);
  const eyeR = useMemo(() => createEyeMaterial(1), []);
  const m = useMemo(
    () => ({
      shell: std(SHELL_WHITE ? 0xe4e6ea : 0x1a1c21, 0.24, SHELL_WHITE ? 0.05 : 0.85, { clearcoat: 0.9, clearcoatRoughness: 0.08, envMapIntensity: SHELL_WHITE ? 1.0 : 1.4 }),
      rubber: std(0x0a0a0c, 0.9, 0.05, { envMapIntensity: 0.5 }),
      metal: std(0x2b2e34, 0.28, 0.9),
      dark: std(0x08090b, 0.34, 0.6, { clearcoat: 0.4, envMapIntensity: 0.8 }),
      arm: std(0x1c1e23, 0.38, 0.8),
      ear: std(0x0d0e11, 0.22, 0.9, { clearcoat: 0.6 }),
      lens: std(0x010204, 0.05, 0.2, { clearcoat: 1, envMapIntensity: 0.6 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(), toneMapped: false }),
      ringGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.25, 1.4), toneMapped: false }),
    }),
    [],
  );

  const group = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const coreLight = useRef<THREE.PointLight>(null);
  const eyeLight = useRef<THREE.PointLight>(null);

  useEffect(
    () => () => {
      [body, h].forEach((set) => Object.values(set).forEach((v) => v instanceof THREE.BufferGeometry && v.dispose()));
      Object.values(m).forEach((v) => v.dispose());
      head.material.dispose();
      eyeL.material.dispose();
      eyeR.material.dispose();
    },
    [body, h, m, head, eyeL, eyeR],
  );

  useFrame((state, dt) => {
    const { mode, expression } = samuel();
    stepFace(Math.min(dt, 0.1), deriveExpression(mode, expression), mode);
    syncHeadUniforms(head.uniforms);
    syncEyeUniforms(eyeL.material);
    syncEyeUniforms(eyeR.material);

    // luz dos olhos: a cor da expressão "sangra" na sobrancelha e no nariz
    if (eyeLight.current) {
      eyeLight.current.color.copy(head.uniforms.uColor.value as THREE.Color);
      eyeLight.current.intensity = 0.9 * (0.6 + 0.6 * Math.min(1.6, (eyeL.material.uniforms.uGain.value as number) / 1.9));
    }
    m.glow.color.copy(visual.tint).multiplyScalar(2.2);
    if (coreLight.current) coreLight.current.intensity = 0.4 + visual.core * 2.2 * visual.reveal;

    const g = group.current;
    if (g) {
      const t = visual.time;
      g.rotation.y = Math.sin(t * 0.31) * 0.05 + state.pointer.x * 0.16;
      g.rotation.x = Math.sin(t * 0.23) * 0.012 - state.pointer.y * 0.04;
      g.position.y = ROBOT_Y + Math.sin(t * 0.8) * 0.01;
    }
    // a cabeça segue o ponteiro um pouco mais que o corpo (foco, "encara" o usuário)
    const hd = headRef.current;
    if (hd) {
      hd.rotation.y = THREE.MathUtils.damp(hd.rotation.y, state.pointer.x * 0.22, 4, dt);
      hd.rotation.x = THREE.MathUtils.damp(hd.rotation.x, -state.pointer.y * 0.1 + 0.02, 4, dt);
    }
  });

  const pf = body.plateFrontZ;
  return (
    <>
      {/* Ambiente: softbox branco no topo (reflexo na testa/crânio), rim vermelho-alaranjado à esquerda, verde-azulado frio à direita */}
      <Environment resolution={256} frames={1} background={false}>
        <Lightformer form="rect" intensity={2.4} color="#ffffff" position={[0, 6, 1]} scale={[9, 2.5, 1]} />
        <Lightformer form="rect" intensity={3.6} color="#ff4a1a" position={[-5, 1, -2.5]} rotation-y={Math.PI / 2} scale={[8, 1.4, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#22b8cf" position={[5, 1, -2.5]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={3} color="#ff2a2a" position={[0, 0, -6]} scale={[10, 3, 1]} />
        <Lightformer form="circle" intensity={0.5} color="#ffb08a" position={[0, -3, 3]} scale={4} />
        {/* luz de estúdio branca de frente: é ela que faz a carcaça ler como BRANCA (sem tom avermelhado) */}
        {SHELL_WHITE && <Lightformer form="rect" intensity={1.5} color="#ffffff" position={[0, 1.5, 6]} scale={[10, 6, 1]} />}
        {SHELL_WHITE && <Lightformer form="rect" intensity={1.2} color="#ffffff" position={[-4, 3, 3]} rotation-y={0.6} scale={[5, 4, 1]} />}
      </Environment>
      <ambientLight intensity={SHELL_WHITE ? 0.18 : 0.07} color="#ffffff" />
      <directionalLight position={[-3, 3, 3]} intensity={SHELL_WHITE ? 0.9 : 1.1} color="#ffffff" />
      <directionalLight position={[1.5, 1.2, 5]} intensity={SHELL_WHITE ? 0.9 : 1.5} color="#ffffff" />
      <directionalLight position={[-4, 1, -3]} intensity={1.5} color="#ff4a1a" />
      <directionalLight position={[4, 1, -3]} intensity={1.0} color="#22b8cf" />

      <group ref={group} position={[0, ROBOT_Y, 0]} scale={ROBOT_SCALE}>
        <group ref={headRef}>
          {/* crânio + rosto */}
          <mesh geometry={h.head} material={head.material} />
          {/* olhos em brasa dentro das órbitas */}
          {h.eyes.map((e) => (
            <mesh key={e.side} geometry={h.eyePlane} material={e.side < 0 ? eyeL.material : eyeR.material} position={e.pos} quaternion={e.quat} />
          ))}
          <pointLight ref={eyeLight} position={[0, 0.12, 0.62]} distance={1.6} decay={1.8} intensity={0.9} />
          {/* sensor na testa */}
          <group position={[0, 0.78, 0.5]} rotation={[-0.55, 0, 0]}>
            <mesh material={m.lens}>
              <boxGeometry args={[0.16, 0.05, 0.07]} />
            </mesh>
          </group>
          {/* orelhas / fones: disco metálico + aro luminoso */}
          {[-1, 1].map((sg) => (
            <group key={sg} position={[sg * 0.78, 0, -0.02]}>
              <mesh geometry={h.earDisc} material={m.ear} />
              <mesh geometry={h.earRing} material={m.glow} position={[sg * 0.046, 0, 0]} />
            </group>
          ))}
        </group>

        {/* pescoço mecânico: núcleo de borracha, anéis segmentados, cabos hidráulicos */}
        <mesh geometry={h.neckCore} material={m.rubber} position={[0, -1.18, -0.03]} />
        {h.rings.map((r, i) => (
          <mesh key={i} geometry={h.neckRing} material={i % 2 ? m.metal : m.shell} position={[0, r.y, -0.03]} scale={[r.r, r.r * 0.92, r.r * 0.95]} rotation={[Math.PI / 2, 0, 0]} />
        ))}
        {h.cables.map((c, i) => (
          <mesh key={i} geometry={h.cable} material={m.dark} position={c.pos} rotation={[0, 0, c.tilt]} />
        ))}
        {[-1, 1].map((sg) => (
          <mesh key={sg} material={m.glow} position={[sg * 0.13, -1.05, 0.34]}>
            <boxGeometry args={[0.02, 0.5, 0.012]} />
          </mesh>
        ))}

        {/* gola: placas do trapézio com fitas de luz (como na referência) */}
        {[-1, 1].map((sg) => (
          <group key={sg} position={[sg * 0.72, -1.62, 0.02]} rotation={[0, 0, -sg * 0.34]}>
            <mesh geometry={h.collar} material={m.shell} />
            <mesh geometry={h.collarStrip} material={m.glow} position={[0, 0.085, 0.09]} />
          </group>
        ))}

        {/* torso escuro + placa cinza-grafite */}
        <mesh geometry={body.bodyDark} material={m.dark} />
        <mesh geometry={body.plate} material={m.metal} />
        <mesh position={[0, -1.64, pf - 0.02]} material={m.glow}>
          <boxGeometry args={[0.5, 0.022, 0.03]} />
        </mesh>

        {[-1, 1].map((sg) => (
          <group key={sg}>
            <mesh geometry={body.shoulder} material={m.dark} position={[sg * 1.62, -2.02, 0]} />
            <mesh geometry={body.cap} material={m.dark} position={[sg * 2.06, -2.02, 0]} />
            <mesh material={m.glow} position={[sg * 2.11, -2.02, 0.05]}>
              <boxGeometry args={[0.02, 0.03, 0.16]} />
            </mesh>
            <mesh geometry={body.arm} material={m.arm} position={[sg * 1.86, -3.05, 0]} rotation={[0, 0, sg * 0.1]} />
          </group>
        ))}

        <mesh geometry={body.bezel} material={m.metal} position={[0, body.corePos.y, pf + 0.005]} />
        <ChestCore position={body.corePos} />
        <pointLight ref={coreLight} position={[0, body.corePos.y, pf + 0.5]} color="#ff2410" distance={3} decay={1.6} />

        <mesh geometry={body.pedestal} material={m.dark} position={[0, -3.86, 0]} />
        <mesh geometry={body.pedestalRing} material={m.ringGlow} position={[0, -3.74, 0]} />
      </group>
    </>
  );
}

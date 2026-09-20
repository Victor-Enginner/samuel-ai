/**
 * Material holográfico + uniforms COMPARTILHADOS.
 *
 * `holoUniforms` guarda objetos `{ value }`. Cada ShaderMaterial (corpo, reflexo) recebe uma cópia RASA do
 * mapa, então todos apontam para os MESMOS `{ value }`: atualizar uma vez por frame (syncHologramUniforms)
 * atualiza todos. Só `uAlpha` é por-material (o reflexo é mais fraco).
 */
import * as THREE from 'three';
import vert from '../shaders/hologram.vert?raw';
import frag from '../shaders/hologram.frag?raw';
import { visual } from './visual.ts';

export const holoUniforms = {
  uTime: { value: 0 },
  uTint: { value: new THREE.Color() },
  uRim: { value: new THREE.Color() },
  uScanSpeed: { value: 1 },
  uScanDensity: { value: 26 },
  uFlicker: { value: 0 },
  uReveal: { value: 0 },
  uMouth: { value: 0 },
  uEye: { value: 0 },
  uCore: { value: 0 },
  uBreath: { value: 1 },
  uGlitch: { value: 0 },
  uBottomY: { value: -3.5 },
  uCorePos: { value: new THREE.Vector3() },
  uEyeL: { value: new THREE.Vector3() },
  uEyeR: { value: new THREE.Vector3() },
};

export function createHologramMaterial(alpha = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: { ...holoUniforms, uAlpha: { value: alpha } },
    transparent: true,
    depthWrite: false, // aditivo: ordem de desenho não importa e não há "buracos" de z-fighting
    side: THREE.DoubleSide, // vemos o "interior" da projeção (costas do polígono, mais fracas no shader)
    blending: THREE.AdditiveBlending,
  });
}

/** Copia `visual` (derivado por frame) para os uniforms compartilhados. Chamar 1x por frame. */
export function syncHologramUniforms(): void {
  const u = holoUniforms;
  const p = visual.p;
  u.uTime.value = visual.time;
  u.uTint.value.copy(visual.tint);
  u.uRim.value.copy(visual.rim);
  u.uScanSpeed.value = p.scanSpeed;
  u.uScanDensity.value = p.scanDensity;
  u.uFlicker.value = p.flicker;
  u.uReveal.value = visual.reveal;
  u.uMouth.value = visual.mouth;
  u.uEye.value = visual.eyeIntensity * visual.eyeOpen;
  u.uCore.value = visual.core;
  u.uBreath.value = p.breath;
  u.uGlitch.value = visual.glitch;
}

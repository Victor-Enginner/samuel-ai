/**
 * faceDisplay — material da viseira: vidro preto PBR (MeshPhysicalMaterial) com o ROSTO-TELA de LEDs somado ao
 * emissivo via onBeforeCompile (o GLSL está em shaders/face.glsl). Funciona em QUALQUER malha que tenha uma
 * região de viseira com UV 0..1: para um .glb gerado por IA basta criar esse patch de UV sobre a face.
 */
import * as THREE from 'three';
import faceGlsl from '../shaders/face.glsl?raw';
import { face } from './expressions.ts';
import { visual } from '../hologram/visual.ts';

export interface FaceMaterial {
  material: THREE.MeshPhysicalMaterial;
  uniforms: Record<string, { value: unknown }>;
}

export function createFaceMaterial(scale: THREE.Vector2, cell = 0.022): FaceMaterial {
  const uniforms = {
    uFaceT: { value: 0 },
    uFaceColor: { value: new THREE.Color() },
    uFaceGain: { value: 3 },
    uFaceScale: { value: scale.clone() },
    uCell: { value: cell },
    uEyeA: { value: new THREE.Vector4() },
    uEyeB: { value: new THREE.Vector4() },
    uMouthA: { value: new THREE.Vector4() },
    uMouthB: { value: new THREE.Vector4() },
    uFx: { value: new THREE.Vector4() },
    uBlinkF: { value: 1 },
    uBars: { value: new Float32Array(16) },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: 0x000000,
    roughness: 0.05,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.1,
    emissive: 0x000000,
  });
  material.customProgramCacheKey = () => 'samuel-visor-face';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      'varying vec2 vFaceUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFaceUv = uv;');
    shader.fragmentShader =
      faceGlsl +
      '\n' +
      shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += faceEmission(vFaceUv);');
  };
  return { material, uniforms };
}

/** Copia `face` (já interpolado) para os uniforms. Chamar 1x por frame. */
export function syncFaceUniforms(u: FaceMaterial['uniforms']): void {
  const p = face.p;
  (u.uFaceT.value as number) = visual.time;
  (u.uFaceColor.value as THREE.Color).copy(face.color);
  (u.uFaceGain.value as number) = 3 * p.gain * face.strobe;
  (u.uEyeA.value as THREE.Vector4).set(p.eyeW, p.eyeH, p.eyeR, p.eyeTilt);
  (u.uEyeB.value as THREE.Vector4).set(p.eyeArc, p.gazeX + visual.gazeX * 0.8, p.gazeY + visual.gazeY * 0.8, p.eyeSep);
  (u.uMouthA.value as THREE.Vector4).set(p.mouthW, p.mouthOpen, p.mouthCurve, p.mouthTh);
  (u.uMouthB.value as THREE.Vector4).set(p.bars, p.mouthFlat, p.dots, face.shakeY);
  (u.uFx.value as THREE.Vector4).set(p.scan, p.sparkle, p.reticle, p.rainbow);
  (u.uBlinkF.value as number) = face.blinkOpen;
  (u.uBars.value as Float32Array).set(face.bars);
}

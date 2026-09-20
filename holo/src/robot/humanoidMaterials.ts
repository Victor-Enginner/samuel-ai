/**
 * humanoidMaterials — materiais do androide: casco PBR (grafite ou branco) com juntas de painel, fenda da boca
 * com equalizador e queda de mandíbula (tudo injetado via onBeforeCompile) + olho ShaderMaterial (íris mecânica,
 * pálpebras para as expressões). O casco continua sendo MeshPhysicalMaterial: reflexo real do ambiente.
 */
import * as THREE from 'three';
import { face } from './expressions.ts';
import { visual } from '../hologram/visual.ts';
import { audioBus } from '../audio/levels.ts';
import { FACE } from './buildHumanoid.ts';

/** Padrão: carcaça BRANCA brilhante (referência do usuário). ?shell=dark → grafite. */
export const SHELL_WHITE = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('shell') === 'dark');

const HEAD_VERT_PRE = /* glsl */ `
varying vec3 vObj;
uniform float uJaw;
`;
const HEAD_VERT_MAIN = /* glsl */ `
vObj = position;
{
  float frontJ = smoothstep(0.0, 0.35, position.z);
  float jaw = smoothstep(-0.40, -0.56, position.y) * frontJ;
  transformed.y -= uJaw * 0.075 * jaw;
  transformed.z -= uJaw * 0.014 * jaw;
}
`;

const HEAD_FRAG_PRE = /* glsl */ `
varying vec3 vObj;
uniform float uTime;
uniform vec3  uColor;
uniform float uGlow;
uniform float uMouth;
uniform float uMouthLine;
uniform float uBars[16];
uniform float uShellWhite;

float lineM(float d, float w) { return 1.0 - smoothstep(w, w * 1.9, d); }

// x = junta (escurece), y = junta luminosa (emissivo), z = placa (tom ligeiramente diferente)
vec3 seams(vec3 o) {
  vec2 p = o.xy;
  float ax = abs(p.x);
  float front = smoothstep(-0.1, 0.2, o.z);
  float s = 0.0, gl = 0.0, plate = 0.0;

  s = max(s, lineM(ax, 0.006) * step(0.34, p.y));                                        // costura central do crânio
  s = max(s, lineM(abs(p.y - (0.42 - 0.34 * p.x * p.x)), 0.006) * step(ax, 0.64));       // faixa da testa
  float sock = abs(length(vec2(ax - 0.27, (p.y - 0.10) * 1.15)) - 0.235);
  s = max(s, lineM(sock, 0.006) * front * 0.0);                                              // contorno da placa da órbita
  float jawL = abs(p.y - (-0.50 + 0.6 * (ax - 0.30)));
  float jawM = lineM(jawL, 0.006) * step(0.30, ax) * step(-0.95, p.y) * step(p.y, -0.1);
  s = max(s, jawM); gl = max(gl, jawM);                                                  // linha da mandíbula (luminosa)
  s = max(s, lineM(abs(ax - 0.135), 0.005) * step(-0.34, p.y) * step(p.y, -0.04) * front); // laterais do nariz
  s = max(s, lineM(abs(p.y + 0.73), 0.005) * step(ax, 0.22) * front);                    // costura do queixo
  float ear = abs(length(vec2(ax - 0.74, p.y + 0.0)) - 0.235);
  float earM = lineM(ear, 0.005) * step(0.55, ax);
  s = max(s, earM); gl = max(gl, earM);                                                  // aro da orelha (luminoso)
  s = max(s, lineM(abs(p.y - 0.62 + 0.5 * p.x * p.x), 0.004) * step(ax, 0.5) * step(0.5, o.z)); // placa do topo

  plate = smoothstep(0.30, 0.34, p.y) * (1.0 - smoothstep(0.62, 0.7, ax)) + smoothstep(0.30, 0.36, ax) * smoothstep(-0.2, -0.1, p.y) * (1.0 - smoothstep(0.1, 0.2, p.y));
  return vec3(s, gl, clamp(plate, 0.0, 1.0));
}
`;

const HEAD_FRAG_COLOR = /* glsl */ `
vec3 sm3 = seams(vObj);
float plateTone = mix(1.0 + 0.32 * sm3.z, 1.0 - 0.07 * sm3.z, uShellWhite);
diffuseColor.rgb *= plateTone * (1.0 - mix(0.9, 0.82, uShellWhite) * sm3.x);
// órbitas, fenda da boca e queixo em metal escuro (contraste com a carcaça branca; o olho brilha dentro)
float ax2 = abs(vObj.x);
float sockD = 1.0 - smoothstep(0.15, 0.225, length(vec2(ax2 - 0.27, (vObj.y - 0.10) * 1.15)));
float mouthD = (1.0 - smoothstep(0.02, 0.05, abs(vObj.y + 0.46))) * (1.0 - smoothstep(0.19, 0.24, ax2)) * step(0.0, vObj.z);
float darkMask = uShellWhite * max(sockD, mouthD);
diffuseColor.rgb *= 1.0 - 0.95 * darkMask;
`;
const HEAD_FRAG_ROUGH = /* glsl */ `
roughnessFactor = mix(roughnessFactor, 0.85, sm3.x);
roughnessFactor = mix(roughnessFactor, 0.35, darkMask);
`;
const HEAD_FRAG_METAL = /* glsl */ `
metalnessFactor = mix(metalnessFactor, 1.0, darkMask);
`;
const HEAD_FRAG_EMISSIVE = /* glsl */ `
{
  float fr = smoothstep(0.05, 0.3, vObj.z);
  // juntas luminosas: respiram em repouso, acompanham a voz quando fala
  totalEmissiveRadiance += uColor * sm3.y * uGlow * (0.55 + 0.45 * sin(uTime * 1.6));

  // boca: fenda fina sempre discreta; abre e mostra 16 barras de LED quando fala
  vec2 q = vObj.xy - vec2(0.0, ` + FACE.mouthY.toFixed(3) + `);
  float hw = ` + FACE.mouthHalfW.toFixed(3) + `;
  float inX = 1.0 - smoothstep(hw - 0.012, hw, abs(q.x));
  float h = 0.0045 + uMouth * 0.05;
  float slot = (1.0 - smoothstep(h * 0.75, h, abs(q.y))) * inX * fr;
  float idx = clamp(floor((q.x + hw) / (2.0 * hw) * 16.0), 0.0, 15.0);
  float bh = 0.004 + uBars[int(idx)] * 0.05;
  float cell = fract((q.x + hw) / (2.0 * hw) * 16.0);
  float bar = (1.0 - smoothstep(bh * 0.8, bh, abs(q.y))) * smoothstep(0.08, 0.22, cell) * (1.0 - smoothstep(0.78, 0.92, cell));
  totalEmissiveRadiance *= (1.0 - 0.9 * slot * uMouth);
  totalEmissiveRadiance += uColor * (slot * (uMouthLine * 0.55 + 2.4 * bar * uMouth));
}
`;

export interface HeadMaterial {
  material: THREE.MeshPhysicalMaterial;
  uniforms: Record<string, { value: unknown }>;
}

export function createHeadMaterial(): HeadMaterial {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color() },
    uGlow: { value: 1 },
    uJaw: { value: 0 },
    uMouth: { value: 0 },
    uMouthLine: { value: 1 },
    uBars: { value: new Float32Array(16) },
    uShellWhite: { value: SHELL_WHITE ? 1 : 0 },
  };
  const material = new THREE.MeshPhysicalMaterial(
    SHELL_WHITE
      ? { color: 0xeceef2, roughness: 0.2, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.0 }
      : { color: 0x20232a, roughness: 0.3, metalness: 0.72, clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 1.5 },
  );
  material.customProgramCacheKey = () => 'samuel-humanoid-head';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = HEAD_VERT_PRE + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + HEAD_VERT_MAIN);
    shader.fragmentShader =
      HEAD_FRAG_PRE +
      shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + HEAD_FRAG_COLOR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + HEAD_FRAG_ROUGH)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + HEAD_FRAG_METAL)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + HEAD_FRAG_EMISSIVE);
  };
  return { material, uniforms };
}

/** Copia o estado do rosto (já interpolado) para a cabeça. 1x por frame. */
export function syncHeadUniforms(u: HeadMaterial['uniforms']): void {
  const p = face.p;
  const speaking = Math.min(1, Math.max(p.bars, 0));
  (u.uTime.value as number) = visual.time;
  (u.uColor.value as THREE.Color).copy(face.color).multiplyScalar(face.strobe);
  (u.uGlow.value as number) = 1.1 * p.gain;
  const open = Math.min(1, p.mouthOpen / 0.06);
  const talk = speaking * Math.min(1, 0.12 + audioBus.level * 1.4);
  (u.uMouth.value as number) = Math.max(open, talk);
  (u.uJaw.value as number) = Math.min(1, open * 0.9 + talk * 0.8);
  (u.uMouthLine.value as number) = 1 - speaking * 0.4;
  (u.uBars.value as Float32Array).set(face.bars);
}

// ── olho ─────────────────────────────────────────────────────────────────────────
const EYE_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const EYE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3  uColor;
uniform float uSide;     // -1 esquerdo, +1 direito
uniform float uOpen;     // 0..1 abertura (já inclui piscada)
uniform float uTilt;     // >0 zangado (canto interno desce), <0 triste
uniform float uArc;      // >0 feliz "^"
uniform float uRound;    // 0 fenda ... 1 redondo
uniform vec2  uGaze;
uniform float uTime;
uniform float uGain;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float xin = p.x * -uSide;                       // >0 em direção ao nariz

  float ay = max(uOpen * mix(0.55, 1.0, uRound), 0.03);
  float shape = pow(abs(p.x), 2.4) + pow(abs(p.y / ay), 2.4);
  float vis = 1.0 - smoothstep(0.88, 1.0, shape);
  vis *= smoothstep(0.03, -0.03, p.y - (0.62 - uTilt * 1.7 * xin));      // pálpebra superior inclinada

  float yc = 0.5 * (1.0 - p.x * p.x) - 0.32;                              // olho feliz: crescente "^"
  float band = (1.0 - smoothstep(0.12, 0.2, abs(p.y - yc))) * (1.0 - smoothstep(0.86, 1.0, abs(p.x)));
  vis = mix(vis, band, clamp(uArc, 0.0, 1.0));
  if (vis < 0.01) discard;

  vec2 g = p - uGaze * 0.22;
  float r = length(g);
  float a = atan(g.y, g.x);

  float ring = smoothstep(0.30, 0.78, r) * (1.0 - smoothstep(0.80, 0.92, r));
  float ticks = smoothstep(0.42, 0.5, abs(fract(a * 12.0 / 6.2831853 + uTime * 0.04) - 0.5));
  vec3 col = uColor * (0.22 + 1.5 * ring * (0.8 + 0.5 * ticks));
  col += uColor * 0.45 * exp(-r * r * 9.0);                          // brilho quente no centro
  col *= smoothstep(0.08, 0.2, r) * 0.85 + 0.15;                           // pupila escura
  col += vec3(1.0, 0.85, 0.7) * 0.35 * exp(-r * r * 60.0);                 // ponto quente
  col *= 1.0 - smoothstep(0.86, 1.0, r) * 0.85;                            // aro externo escuro
  col += vec3(1.6) * smoothstep(0.13, 0.0, length(p - vec2(-0.3, 0.32)));  // reflexo especular

  gl_FragColor = vec4(col * uGain * vis, 1.0);
}
`;

export interface EyeMaterial {
  material: THREE.ShaderMaterial;
}
export function createEyeMaterial(side: -1 | 1): EyeMaterial {
  const material = new THREE.ShaderMaterial({
    vertexShader: EYE_VERT,
    fragmentShader: EYE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color() },
      uSide: { value: side },
      uOpen: { value: 1 },
      uTilt: { value: 0 },
      uArc: { value: 0 },
      uRound: { value: 0.5 },
      uGaze: { value: new THREE.Vector2() },
      uTime: { value: 0 },
      uGain: { value: 2.0 },
    },
    toneMapped: false,
  });
  return { material };
}

export function syncEyeUniforms(m: THREE.ShaderMaterial): void {
  const p = face.p;
  const u = m.uniforms;
  (u.uColor.value as THREE.Color).copy(face.color);
  u.uOpen.value = Math.min(1, (p.eyeH / 0.085) * face.blinkOpen);          // eyeH neutro 0.07 → ~0.82
  u.uTilt.value = p.eyeTilt;
  u.uArc.value = p.eyeArc;
  u.uRound.value = 0.25 + 0.75 * p.eyeR;
  (u.uGaze.value as THREE.Vector2).set(p.gazeX + visual.gazeX * 0.8, p.gazeY + visual.gazeY * 0.8);
  u.uTime.value = visual.time;
  u.uGain.value = 1.9 * p.gain * face.strobe;
}

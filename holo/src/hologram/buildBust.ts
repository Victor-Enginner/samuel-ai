/**
 * buildBust — busto humanoide PROCEDURAL (cabeça + pescoço + tronco) numa única BufferGeometry.
 *
 * Por que procedural e não um .glb? (1) o repo hoje só tem orbes — nenhum humanoide; (2) baixar um head-scan
 * traria licença/peso/dependência externa; (3) o shader holográfico esconde a topologia: o que vende o
 * "holograma" é fresnel + scanlines + emissivos, não polígonos. A troca por um .glb real depois é 1 linha:
 * o resto do sistema só precisa de (geometry com atributo aPart) + posições de olhos/núcleo, que esta função devolve.
 *
 * Técnica de esculpir: esfera → cabeça (mandíbula larga, queixo curto) + soma de gaussianas 2D no plano do
 * rosto (x,y) que empurram os vértices frontais em Z (cavas dos olhos, ponte/ponta do nariz, maçãs, lábios,
 * queixo). Barato, suave e fácil de ajustar: cada traço é uma linha da tabela FEATURES.
 *
 * Espaço do busto: cabeça x∈[-0.8,0.8], y∈[-0.92,1] (queixo → topo), z frente = +. O tronco desce até y≈-3.2.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HEAD_W = 0.8;
const HEAD_D = 0.88;
const JAW_TAPER_X = 0.12;
const JAW_TAPER_Z = 0.1;

/** Tronco: elipsoide achatado (ombros largos, pouca altura/profundidade). */
const CHEST = { cy: -2.15, rx: 1.7, ry: 1.05, rz: 0.78, z0: -0.05 };

/** [cx, cy, sx, sy, amplitude] — gaussiana que desloca a superfície em +Z (amp<0 = cava). */
const FEATURES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0.0, 0.55, 0.42, 0.22, 0.05], // testa
  [0.0, 0.21, 0.46, 0.06, 0.085], // arcada superciliar
  [-0.32, 0.06, 0.14, 0.09, -0.12], // órbita E
  [0.32, 0.06, 0.14, 0.09, -0.12], // órbita D
  [0.0, 0.0, 0.06, 0.19, 0.13], // ponte do nariz
  [0.0, -0.32, 0.09, 0.075, 0.23], // ponta do nariz
  [-0.12, -0.35, 0.065, 0.05, 0.09], // asa E
  [0.12, -0.35, 0.065, 0.05, 0.09], // asa D
  [-0.46, -0.12, 0.16, 0.11, 0.085], // maçã E
  [0.46, -0.12, 0.16, 0.11, 0.085], // maçã D
  [-0.4, -0.44, 0.13, 0.14, -0.075], // face oca E
  [0.4, -0.44, 0.13, 0.14, -0.075], // face oca D
  [-0.68, 0.15, 0.08, 0.15, -0.05], // têmpora E
  [0.68, 0.15, 0.08, 0.15, -0.05], // têmpora D
  [0.0, -0.55, 0.18, 0.035, 0.075], // lábio superior
  [0.0, -0.66, 0.16, 0.04, 0.085], // lábio inferior
  [0.0, -0.603, 0.18, 0.01, -0.08], // linha da boca
  [0.0, -0.82, 0.2, 0.09, 0.11], // queixo
];

const smooth = THREE.MathUtils.smoothstep;

/** afunilamento da mandíbula: 0 acima do meio do rosto → 1 no queixo */
const jawT = (y: number) => {
  const x = THREE.MathUtils.clamp((0.1 - y) / 1.0, 0, 1);
  return x * x * (3 - 2 * x);
};

function features(x: number, y: number): number {
  let d = 0;
  for (const [cx, cy, sx, sy, amp] of FEATURES) {
    const dx = (x - cx) / sx;
    const dy = (y - cy) / sy;
    d += amp * Math.exp(-0.5 * (dx * dx + dy * dy));
  }
  return d;
}

/**
 * Z da superfície do rosto em (x,y) — usado p/ assentar os olhos exatamente sobre a pele.
 * Válido para y > -0.15 (região dos olhos): abaixo disso a mandíbula é alargada/comprimida em buildHead
 * e esta fórmula analítica deixa de bater.
 */
export function faceSurfaceZ(x: number, y: number): number {
  const t = jawT(y);
  const dirX = x / (HEAD_W * (1 - JAW_TAPER_X * t));
  const dirZ = Math.sqrt(Math.max(0, 1 - dirX * dirX - y * y));
  return HEAD_D * dirZ * (1 - JAW_TAPER_Z * t) + features(x, y);
}

function buildHead(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 176, 132);
  g.deleteAttribute('uv'); // uv/normal duplicam vértices nas costuras; removê-los deixa o merge soldar a malha
  g.deleteAttribute('normal');
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i);
    const dy = pos.getY(i);
    const dz = pos.getZ(i);

    // Mandíbula: a esfera afunila demais embaixo (vira ovo). Alarga o terço inferior proporcionalmente
    // ao quanto ele "fechou" (1-r) e encurta o queixo.
    const r = Math.sqrt(Math.max(0, 1 - dy * dy));
    const k = 1 - smooth(dy, -0.85, -0.15);
    const widen = 1 + 0.34 * k * (1 - r);
    const y = dy < -0.7 ? -0.7 + (dy + 0.7) * 0.72 : dy;

    const t = jawT(y);
    const x = dx * HEAD_W * (1 - JAW_TAPER_X * t) * widen;
    let z = dz * HEAD_D * (1 - JAW_TAPER_Z * t) * widen;
    z += features(x, y) * smooth(dz, 0.05, 0.45); // só a metade frontal recebe os traços
    pos.setXYZ(i, x, y, z);
  }
  return g;
}

function buildNeck(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.36, 0.5, 1.0, 56, 10, true);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g.scale(1, 1, 0.88);
  g.translate(0, -1.27, -0.06);
  return g;
}

function buildChest(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 112, 72);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g.scale(CHEST.rx, CHEST.ry, CHEST.rz);
  g.translate(0, CHEST.cy, CHEST.z0);
  // ombros caídos: rebaixa as laterais (trapézio) p/ o busto não parecer uma bola
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(pos.getX(i)) / CHEST.rx;
    const h = Math.max(0, pos.getY(i) - CHEST.cy + 0.2);
    pos.setY(i, pos.getY(i) - 0.55 * smooth(ax, 0.15, 1.0) * h);
  }
  return g;
}

export interface Bust {
  geometry: THREE.BufferGeometry;
  eyeL: THREE.Vector3;
  eyeR: THREE.Vector3;
  corePos: THREE.Vector3;
  bottomY: number; // y (espaço do busto) onde o corpo dissolve
}

export function buildBust(): Bust {
  const parts: Array<[THREE.BufferGeometry, number]> = [
    [buildHead(), 0],
    [buildNeck(), 1],
    [buildChest(), 2],
  ];
  const merged = parts.map(([g, part]) => {
    const soldered = mergeVertices(g, 1e-4); // solda costuras → normais contínuas (sem "risco" no meio do rosto)
    soldered.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(soldered.attributes.position.count).fill(part), 1));
    soldered.computeVertexNormals();
    return soldered;
  });
  const geometry = mergeGeometries(merged, false);
  geometry.computeBoundingSphere();

  const eyeY = 0.06;
  const eyeX = 0.32;
  const eyeL = new THREE.Vector3(-eyeX, eyeY, faceSurfaceZ(-eyeX, eyeY) + 0.012);
  const eyeR = new THREE.Vector3(eyeX, eyeY, faceSurfaceZ(eyeX, eyeY) + 0.012);

  // Núcleo no esterno: z da superfície do tronco em (0, y)
  const coreY = -2.42;
  const u = (coreY - CHEST.cy) / CHEST.ry;
  const chestZ = CHEST.z0 + CHEST.rz * Math.sqrt(Math.max(0, 1 - u * u));
  const corePos = new THREE.Vector3(0, coreY, chestZ - 0.02);

  return { geometry, eyeL, eyeR, corePos, bottomY: -3.25 };
}

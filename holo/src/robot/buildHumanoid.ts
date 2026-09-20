/**
 * buildHumanoid — cabeça de androide SÉRIO (crânio de placas, sobrancelha pesada, órbitas fundas, nariz, maçãs,
 * mandíbula, boca em fenda) e pescoço mecânico, tudo por CÓDIGO (sem GLB). Referência de estilo: rosto humanoide
 * frio e focado, olhos vermelho-alaranjados brilhando dentro de órbitas escuras.
 *
 * Como o rosto é esculpido: uma esfera densa é deformada para o ovoide-base (headPoint) e depois recebe um
 * RELEVO analítico `relief(x, y)` (soma de gaussianas: crista da sobrancelha, órbitas, ponte/ponta do nariz,
 * maçãs, sulco da boca, queixo). Só a metade frontal recebe relevo. Normais recalculadas → o PBR "lê" a forma.
 *
 * Espaço: y para cima, z para a frente; cabeça de −1 (queixo) a +1 (topo). Mesma escala do buildRobot.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { headPoint } from './buildRobot.ts';

/** smoothstep aceitando limites invertidos (a > b) */
const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gauss = (v: number, s: number) => Math.exp(-(v * v) / (2 * s * s));
const hyp = (a: number, b: number) => Math.hypot(a, b);

export const FACE = {
  eyeX: 0.27,
  eyeY: 0.1,
  mouthY: -0.46,
  mouthHalfW: 0.2,
};

/** Relevo facial (unidades da cabeça). Positivo = para fora. (x,y) no plano frontal do ovoide-base. */
export function relief(x: number, y: number): number {
  const ax = Math.abs(x);
  let d = 0;

  // sobrancelha: crista pesada, mais baixa junto ao nariz → olhar franzido/sério
  const browY = 0.205 + 0.2 * ax;
  d += gauss(y - browY, 0.04) * 0.095 * (1 - sm(0.5, 0.64, ax));
  // testa: leve placa elevada acima da sobrancelha
  d += sm(0.3, 0.36, y) * (1 - sm(0.62, 0.72, ax)) * 0.012;

  // órbitas fundas
  d -= gauss(hyp(ax - FACE.eyeX, (y - FACE.eyeY) * 1.2), 0.11) * 0.085;
  // olheira sutil
  d -= gauss(hyp(ax - FACE.eyeX, (y + 0.05) * 1.4), 0.1) * 0.018;

  // nariz: ponte que cresce para baixo, ponta e asas
  d += gauss(x, 0.05 + 0.03 * sm(0.1, -0.25, y)) * (0.04 + 0.085 * sm(0.16, -0.22, y)) * sm(-0.34, -0.24, y);
  d += gauss(hyp(x, (y + 0.265) * 1.1), 0.058) * 0.06;
  d += gauss(hyp(ax - 0.1, y + 0.285), 0.045) * 0.035;

  // maçãs do rosto e depressão entre maçã e mandíbula
  d += gauss(hyp(ax - 0.43, (y + 0.13) * 1.1), 0.14) * 0.05;
  d -= gauss(hyp(ax - 0.46, y + 0.42), 0.12) * 0.03;

  // boca: sulco + lábios discretos
  const w = 1 - sm(0.24, 0.31, ax);
  d -= gauss(y - FACE.mouthY, 0.02) * 0.03 * w;
  d += gauss(y - (FACE.mouthY + 0.055), 0.035) * 0.022 * w;
  d += gauss(y - (FACE.mouthY - 0.06), 0.04) * 0.026 * w;

  // queixo
  d += gauss(hyp(x, (y + 0.78) * 1.3), 0.14) * 0.055;
  return d;
}

const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
/** expoente da superelipsoide: <1 deixa o crânio mais quadrado (menos "ovo"), sem pontas */
const SQUARE = 0.82;
const spow = (v: number) => Math.sign(v) * Math.abs(v) ** SQUARE;

/** Crânio: esfera densa → ovoide (headPoint) → relevo facial (só onde z>0). */
export function humanoidHead(): { geometry: THREE.BufferGeometry; vertices: Float32Array } {
  const g = new THREE.SphereGeometry(1, 256, 192);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _d.fromBufferAttribute(pos, i);
    _s.set(spow(_d.x), spow(_d.y), spow(_d.z));
    headPoint(_s, _p);
    const front = sm(0.02, 0.35, _d.z);
    const r = front > 0 ? relief(_p.x, _p.y) * front : 0;
    _p.addScaledVector(_d, r);
    pos.setXYZ(i, _p.x, _p.y, _p.z);
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return { geometry: m, vertices: (m.attributes.position as THREE.BufferAttribute).array as Float32Array };
}

/** Ponto e normal da superfície frontal mais próxima de (x,y) — para encaixar os olhos nas órbitas. */
export function surfaceAt(geo: THREE.BufferGeometry, x: number, y: number): { pos: THREE.Vector3; normal: THREE.Vector3 } {
  const P = geo.attributes.position as THREE.BufferAttribute;
  const N = geo.attributes.normal as THREE.BufferAttribute;
  let best = 1e9;
  let bi = 0;
  for (let i = 0; i < P.count; i++) {
    if (N.getZ(i) < 0.2) continue;
    const dd = (P.getX(i) - x) ** 2 + (P.getY(i) - y) ** 2 + 0.0 * P.getZ(i);
    if (dd < best) { best = dd; bi = i; }
  }
  return { pos: new THREE.Vector3(P.getX(bi), P.getY(bi), P.getZ(bi)), normal: new THREE.Vector3(N.getX(bi), N.getY(bi), N.getZ(bi)).normalize() };
}

export interface HumanoidParts {
  head: THREE.BufferGeometry;
  eyes: Array<{ side: -1 | 1; pos: THREE.Vector3; quat: THREE.Quaternion }>;
  eyePlane: THREE.BufferGeometry;
  earDisc: THREE.BufferGeometry;
  earRing: THREE.BufferGeometry;
  neckCore: THREE.BufferGeometry;
  neckRing: THREE.BufferGeometry;
  cable: THREE.BufferGeometry;
  collar: THREE.BufferGeometry;
  collarStrip: THREE.BufferGeometry;
  rings: Array<{ y: number; r: number }>;
  cables: Array<{ pos: THREE.Vector3; tilt: number }>;
}

export function buildHumanoid(): HumanoidParts {
  const { geometry: head } = humanoidHead();

  const eyes = ([-1, 1] as const).map((side) => {
    const s = surfaceAt(head, side * FACE.eyeX, FACE.eyeY);
    // o olho "olha para a frente": normal da órbita misturada com +z
    const n = s.normal.clone().lerp(new THREE.Vector3(0, 0, 1), 0.6).normalize();
    return { side, pos: s.pos.clone().addScaledVector(s.normal, 0.03), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n) };
  });

  const earDisc = new THREE.CylinderGeometry(0.2, 0.2, 0.09, 48);
  earDisc.rotateZ(Math.PI / 2);
  const earRing = new THREE.TorusGeometry(0.215, 0.012, 8, 64);
  earRing.rotateY(Math.PI / 2);

  // pescoço mecânico: núcleo de borracha + anéis segmentados + cabos hidráulicos
  const rings = Array.from({ length: 6 }, (_, i) => ({ y: -0.84 - i * 0.115, r: 0.31 + i * 0.022 }));
  const cables = [-1.05, -0.62, -0.2, 0.2, 0.62, 1.05, 2.6, -2.6].map((a) => ({ pos: new THREE.Vector3(Math.sin(a) * 0.36, -1.2, Math.cos(a) * 0.32), tilt: Math.sin(a) * 0.05 }));

  const collar = new THREE.CapsuleGeometry(0.12, 0.95, 8, 24);
  collar.rotateZ(Math.PI / 2);
  const collarStrip = new THREE.BoxGeometry(0.86, 0.014, 0.02);

  return {
    head,
    eyes,
    eyePlane: new THREE.PlaneGeometry(0.46, 0.46),
    earDisc,
    earRing,
    neckCore: new THREE.CylinderGeometry(0.26, 0.31, 0.9, 40),
    neckRing: new THREE.TorusGeometry(1, 0.038, 10, 56),
    cable: new THREE.CylinderGeometry(0.014, 0.014, 0.74, 8),
    collar,
    collarStrip,
    rings,
    cables,
  };
}

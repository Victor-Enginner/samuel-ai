/**
 * buildRobot — humanoide de superfície dura (inspirado em robôs de serviço: capacete oval com viseira de vidro
 * preto, pescoço de tecido, torso em placa, ombros esféricos) construído por CÓDIGO. Só geometria; materiais
 * e luzes ficam em RobotBust.tsx. Sem logotipo/texto: o "X"/símbolo do peito é o núcleo de magma do Samuel.
 *
 * Espaço: y para cima, z para a frente; cabeça de −1 (queixo) a +1 (topo), centrada na origem.
 * Por que primitivas suaves? Robô de superfície dura = formas lisas e bem definidas; num render PBR com bloom
 * o que vende é o reflexo em curvas limpas — exatamente o que primitivas + normais suaves entregam.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const smooth = THREE.MathUtils.smoothstep;

/** Direção unitária → ponto na casca do capacete (ovo: mais estreito no queixo). */
export function headPoint(d: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  const t = 1 - smooth(d.y, -1, 0.15); // 0 no topo/meio, 1 no queixo
  const w = 0.74 * (1 - 0.2 * t);
  const depth = 0.84 * (1 - 0.1 * t);
  return out.set(d.x * w, d.y, d.z * depth);
}

const dirOf = (phi: number, th: number, out = new THREE.Vector3()) =>
  out.set(Math.sin(phi) * Math.cos(th), Math.sin(th), Math.cos(phi) * Math.cos(th));

function smoothGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

function helmet(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 128, 96);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    headPoint(v, v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return smoothGeo(g);
}

/** Patch da viseira sobre o capacete, com UV 0..1 (é onde o rosto-tela é desenhado). */
const VISOR = { phi: 0.6, thLo: -0.62, thHi: 0.55, nu: 72, nv: 64 };
function visor(): { geometry: THREE.BufferGeometry; scale: THREE.Vector2 } {
  const { phi, thLo, thHi, nu, nv } = VISOR;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const d = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      dirOf(THREE.MathUtils.lerp(-phi, phi, i / nu), THREE.MathUtils.lerp(thLo, thHi, j / nv), d);
      headPoint(d, p);
      p.addScaledVector(d, 0.006); // 6 mm acima do casco: vidro por cima
      pos.push(p.x, p.y, p.z);
      uv.push(i / nu, j / nv);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = a + nu + 1;
      idx.push(a, b, c, b, c + 1, c); // dois triângulos por célula, ambos com normal voltada para +z (fora)
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // tamanho físico aproximado do patch (largura no equador × altura em arco)
  const wPhys = 2 * 0.74 * Math.sin(phi);
  const hPhys = Math.sin(thHi) - Math.sin(thLo);
  return { geometry: g, scale: new THREE.Vector2(wPhys, hPhys) };
}

function neck(): THREE.BufferGeometry {
  // Manga de tecido nervurada: LatheGeometry com raio modulado por seno
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const y = THREE.MathUtils.lerp(-0.8, -1.62, t);
    pts.push(new THREE.Vector2(0.34 + 0.16 * t * t + 0.012 * Math.sin(t * 60), y));
  }
  const g = new THREE.LatheGeometry(pts, 64);
  g.scale(1, 1, 0.9);
  g.translate(0, 0, -0.06);
  return smoothGeo(g);
}

function plate(halfTop: number, halfMid: number, halfBot: number, yTop: number, yBot: number, depth: number, bevel: number) {
  const s = new THREE.Shape();
  const yMid = THREE.MathUtils.lerp(yTop, yBot, 0.25);
  s.moveTo(-halfTop, yTop);
  s.lineTo(halfTop, yTop);
  s.quadraticCurveTo(halfMid * 1.02, yTop - 0.02, halfMid, yMid);
  s.lineTo(halfBot, yBot);
  s.lineTo(-halfBot, yBot);
  s.lineTo(-halfMid, yMid);
  s.quadraticCurveTo(-halfMid * 1.02, yTop - 0.02, -halfTop, yTop);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 10, curveSegments: 24 });
  g.translate(0, 0, -depth / 2);
  return smoothGeo(g);
}

export interface Robot {
  helmet: THREE.BufferGeometry;
  visor: THREE.BufferGeometry;
  visorScale: THREE.Vector2;
  neck: THREE.BufferGeometry;
  bodyDark: THREE.BufferGeometry; // torso preto (fundo)
  plate: THREE.BufferGeometry; // placa cinza central
  shoulder: THREE.BufferGeometry;
  cap: THREE.BufferGeometry; // tampa do ombro (disco)
  arm: THREE.BufferGeometry;
  pedestal: THREE.BufferGeometry;
  pedestalRing: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
  strip: THREE.BufferGeometry;
  bezel: THREE.BufferGeometry;
  cameras: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }>;
  strips: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }>;
  corePos: THREE.Vector3;
  plateFrontZ: number;
}

export function buildRobot(): Robot {
  const v = visor();

  // câmeras na testa e no queixo da viseira (como no robô de referência), e frestas de luz nas laterais
  const cameras = [0.5, -0.5].map((th) => {
    const d = dirOf(0, th);
    const pos = headPoint(d).addScaledVector(d, 0.012);
    return { pos, quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d) };
  });
  const strips = [-1, 1].map((sg) => {
    const d = dirOf(sg * 0.98, -0.42);
    const pos = headPoint(d).addScaledVector(d, 0.006);
    return { pos, quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(sg * 0.3, 1, 0.1).normalize()) };
  });

  const depth = 0.5;
  const bevel = 0.14;
  const plateFrontZ = depth / 2 + bevel; // a extrusão é centrada em z=0 e o bisel avança mais `bevel`
  const corePos = new THREE.Vector3(0, -2.55, plateFrontZ + 0.02);

  const cap = new THREE.CylinderGeometry(0.38, 0.38, 0.08, 48);
  cap.rotateZ(Math.PI / 2);

  const pedestalRing = new THREE.TorusGeometry(0.96, 0.014, 8, 128);
  pedestalRing.rotateX(Math.PI / 2);

  return {
    helmet: helmet(),
    visor: v.geometry,
    visorScale: v.scale,
    neck: neck(),
    bodyDark: plate(0.62, 1.42, 1.05, -1.55, -3.7, 0.3, 0.1), // mais fino que a placa: ela sobressai à frente
    plate: plate(0.5, 0.92, 0.82, -1.6, -3.66, depth, bevel),
    shoulder: new THREE.SphereGeometry(0.5, 48, 32),
    cap,
    arm: new THREE.CapsuleGeometry(0.33, 1.25, 10, 32),
    pedestal: new THREE.CylinderGeometry(0.92, 1.02, 0.24, 64),
    pedestalRing,
    lens: new THREE.CylinderGeometry(0.06, 0.068, 0.04, 40),
    strip: new THREE.CapsuleGeometry(0.016, 0.3, 4, 10),
    bezel: new THREE.TorusGeometry(0.29, 0.034, 12, 64),
    cameras,
    strips,
    corePos,
    plateFrontZ,
  };
}

/**
 * Samuel AI — Orbe GLB v6
 * Extrai APENAS Object_8 (Icosphere) do GLB — planos bokeh nunca entram na cena
 */

const ORB_SIZE = 480;

const STATE_CFG = {
  standby:  { timeScale: 0.6,  lightInt: 1.5, pulseAmp: 0.012, pulseFreq: 1.2, rotMult: 0.5 },
  thinking: { timeScale: 2.2,  lightInt: 3.5, pulseAmp: 0.055, pulseFreq: 5.0, rotMult: 2.0 },
  speaking: { timeScale: 1.4,  lightInt: 4.0, pulseAmp: 0.040, pulseFreq: 3.0, rotMult: 1.1 },
  error:    { timeScale: 0.8,  lightInt: 1.8, pulseAmp: 0.020, pulseFreq: 1.5, rotMult: 0.6 },
};

const STATE_COLORS = {
  standby:  new THREE.Color(0x44aaff),
  thinking: new THREE.Color(0xaa55ff),
  speaking: new THREE.Color(0x33ffaa),
  error:    new THREE.Color(0xff8833),
};

/* ─── Partículas de aura ─────────────────────────────── */
function buildAura(scene) {
  const N   = 200;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  const sd  = new Float32Array(N);
  const sz  = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const r  = 1.4 + Math.random() * 2.2;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    pos[i*3]   = r * Math.sin(ph) * Math.cos(th);
    pos[i*3+1] = r * Math.sin(ph) * Math.sin(th);
    pos[i*3+2] = r * Math.cos(ph);
    sd[i] = Math.random() * 100;
    sz[i] = Math.random() * 4 + 1.5;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed',    new THREE.BufferAttribute(sd, 1));
  geo.setAttribute('aSize',    new THREE.BufferAttribute(sz, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x44aaff) } },
    vertexShader: `
      attribute float aSeed; attribute float aSize;
      uniform float uTime; varying float vA;
      void main(){
        float t=uTime*0.12+aSeed;
        vec3 p=position;
        float r=length(p.xz);
        float a=atan(p.z,p.x)+t*0.22;
        p.x=cos(a)*r; p.z=sin(a)*r;
        p.y+=sin(t*0.9+aSeed)*0.18;
        vA=(sin(t*1.1+aSeed*2.3)*0.5+0.5)*0.65;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_PointSize=aSize*(300./-mv.z);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){
        float d=distance(gl_PointCoord,vec2(.5));
        if(d>.5)discard;
        gl_FragColor=vec4(uColor,(1.-smoothstep(.0,.5,d))*vA);
      }`,
    transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  return pts;
}

/* ─── Esfera procedural de fallback ─────────────────── */
function buildFallbackOrb(scene) {
  const geo = new THREE.IcosahedronGeometry(1.3, 6);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x001a44),
    emissive: new THREE.Color(0x0066ff),
    emissiveIntensity: 2.0,
    metalness: 0.0, roughness: 0.05,
    transmission: 0.75, thickness: 1.2,
    transparent: true, opacity: 0.92,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.baseEmissive = 2.0;
  scene.add(mesh);
  return mesh;
}

/* ═══════════════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════════════ */
function initOrb(canvasId) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;

  /* Renderer */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(ORB_SIZE, ORB_SIZE, false); // false = não muda CSS (CSS controla o tamanho)
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding      = THREE.sRGBEncoding;
  renderer.toneMapping         = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;

  /* Cena — fundo NULO */
  const scene = new THREE.Scene();
  scene.background = null;

  /* Câmera */
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  camera.position.set(0, 0, 5.5);

  /* Luzes */
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const key  = new THREE.PointLight(0x88ccff, 3.0, 25); key.position.set(2, 3, 4);
  const fill = new THREE.PointLight(0x4433ff, 1.5, 20); fill.position.set(-4, -1, 2);
  const back = new THREE.PointLight(0x00ffcc, 1.5, 20); back.position.set(0, -3, -5);
  scene.add(key, fill, back);

  /* Aura */
  const aura = buildAura(scene);

  /* Estado */
  let currentState = 'standby';
  let targetCfg    = { ...STATE_CFG.standby };
  let lerpCfg      = { ...STATE_CFG.standby };

  function setState(s) {
    if (s === currentState) return;
    currentState = s;
    targetCfg    = { ...STATE_CFG[s] || STATE_CFG.standby };
    key.color.copy(STATE_COLORS[s]  || STATE_COLORS.standby);
    aura.material.uniforms.uColor.value.copy(STATE_COLORS[s] || STATE_COLORS.standby);
  }

  window.setOrbState  = setState;
  window._orbInstance = { setState };

  /* ── Carrega GLB — adiciona SOMENTE Object_8 ─────── */
  let orbMesh  = null;
  let mixer    = null;

  const loader = new THREE.GLTFLoader();
  loader.load('/assets/magical_orb.glb',
    (gltf) => {
      /* Procura especificamente o nó Object_8 (Icosphere) */
      let icosphere = null;
      gltf.scene.traverse(node => {
        if (node.name === 'Object_8' && node.isMesh) {
          icosphere = node;
        }
      });

      if (!icosphere) {
        /* Fallback: pega qualquer mesh que não seja plano */
        gltf.scene.traverse(node => {
          if (node.isMesh && !icosphere) {
            const s = node.geometry.boundingSphere;
            node.geometry.computeBoundingSphere();
            if (node.geometry.boundingSphere.radius > 0.3) {
              icosphere = node;
            }
          }
        });
      }

      if (icosphere) {
        /* Clona só a geometria — não traz o parent/scene do GLB */
        const geo  = icosphere.geometry.clone();
        const mat  = new THREE.MeshPhysicalMaterial({
          color:             new THREE.Color(0x001a44),
          emissive:          new THREE.Color(0x0066ff),
          emissiveIntensity: 2.0,
          metalness:         0.0,
          roughness:         0.05,
          transmission:      0.75,
          thickness:         1.2,
          transparent:       true,
          opacity:           0.92,
        });
        const mesh = new THREE.Mesh(geo, mat);

        /* Normaliza tamanho */
        geo.computeBoundingSphere();
        const r = geo.boundingSphere.radius;
        const s = 1.4 / r;
        mesh.scale.setScalar(s);
        mesh.userData.baseScale   = s;
        mesh.userData.baseEmissive = 2.0;

        scene.add(mesh);
        orbMesh = mesh;

        /* Animações do mixer no objeto original (não afeta a cena) */
        if (gltf.animations?.length) {
          mixer = new THREE.AnimationMixer(icosphere);
          gltf.animations.forEach(clip => mixer.clipAction(clip).play());
        }

        console.log('[Orb] GLB pronto — só icosphere adicionado, planos bokeh ignorados');
      } else {
        console.warn('[Orb] Object_8 não encontrado — usando fallback procedural');
        orbMesh = buildFallbackOrb(scene);
      }
    },
    null,
    (err) => {
      console.warn('[Orb] Erro ao carregar GLB — fallback procedural', err);
      orbMesh = buildFallbackOrb(scene);
    }
  );

  /* Mouse parallax */
  let mx = 0, my = 0;
  window.addEventListener('mousemove', e => {
    mx = (e.clientX / window.innerWidth  - 0.5) * 2;
    my = (e.clientY / window.innerHeight - 0.5) * 2;
  });

  /* ── Loop ─────────────────────────────────────────── */
  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    const lr = 0.035;
    for (const k of Object.keys(lerpCfg)) {
      lerpCfg[k] += (targetCfg[k] - lerpCfg[k]) * lr;
    }

    if (mixer) mixer.update(0.016 * lerpCfg.timeScale);

    if (orbMesh) {
      const bs    = orbMesh.userData.baseScale || 1;
      const pulse = 1.0 + Math.sin(t * lerpCfg.pulseFreq) * lerpCfg.pulseAmp;
      orbMesh.scale.setScalar(bs * pulse);
      orbMesh.position.y  = Math.sin(t * 0.55) * 0.07;
      orbMesh.rotation.y += 0.003 * lerpCfg.rotMult;
      orbMesh.rotation.x  = Math.sin(t * 0.18) * 0.04 - my * 0.03;
      orbMesh.rotation.z  = Math.cos(t * 0.14) * 0.025 + mx * 0.02;

      const ec   = STATE_COLORS[currentState] || STATE_COLORS.standby;
      const base = orbMesh.userData.baseEmissive ?? 2.0;
      orbMesh.material.emissiveIntensity +=
        ((base * lerpCfg.lightInt / 2.0) - orbMesh.material.emissiveIntensity) * 0.05;
      orbMesh.material.emissive.lerp(ec, 0.03);
    }

    key.intensity  = lerpCfg.lightInt * (1 + Math.sin(t * lerpCfg.pulseFreq) * 0.12);
    fill.intensity = lerpCfg.lightInt * 0.45;
    back.intensity = lerpCfg.lightInt * 0.50;

    aura.material.uniforms.uTime.value = t;
    aura.rotation.y = t * 0.025;

    renderer.render(scene, camera);
  }

  animate();
  return window._orbInstance;
}

/* Bootstrap */
function tryInitOrb() {
  if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
    setTimeout(tryInitOrb, 80);
    return;
  }
  window._orbInstance = initOrb('orbThreeCanvas');
}
tryInitOrb();

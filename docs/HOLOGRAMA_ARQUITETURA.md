# SAMUEL HOLOGRAMA — Arquitetura do frontend holográfico

> App novo e **isolado** em `samuel-ai/holo/` (React + Vite + R3F). Não altera `public/app.js`, `voice-mode.js` nem `src/server.js`.
> Abre em **`/holo.html`** (mesma origem do backend). Estado em 2026-09-20: Fases 1, 2, 4 e 5 (parcial) entregues; Fase 3 implementada mas **não testada contra o backend real**.

## 0. Como rodar

```bash
cd samuel-ai/holo
npm install
npm run build      # gera public/holo.html + public/holo/*  (servido pelo próprio Samuel)
npm test           # 9 testes da lógica pura (estados + protocolo WS)
npm run typecheck
npm run dev        # http://localhost:5173/holo.html?debug=1  (proxy WS → :5070; sem backend cai em MODO DEMO)
```

Depois do build: `http://localhost:5070/holo.html` (ou `https://localhost:5443/holo.html`).
Query params úteis: `?autostart=1` (pula o clique de boot), `?debug=1` (painel de simulação de estados).

---

## 1. Auditoria do frontend atual

| Item | Achado |
|---|---|
| Stack | Vanilla JS **sem build**: `public/app.js` (~100 KB, tudo global), `voice-mode.js`, `orb.js`, `particles.js`, `voice/{vad,duplex}.js` |
| 3D | Three **r128 via CDN** (cdnjs/jsdelivr) + `GLTFLoader` de `examples/js`. Só orbes (`magical_orb.glb`, `color_orb.glb`). **Nenhum modelo humanoide.** |
| Estado | Objeto `state` global + `window.VoiceMode`; estados do orb setados à mão em `ws.onmessage` (`thinking`→pensando, `stream_token`→falando…) |
| Áudio TTS | `new Audio(blobUrl)` **por chunk** com fila (`_audioQueue`). `AnalyserNode` só em `voice-mode.js`, ligado ao `<audio>` corrente |
| STT | `SpeechRecognition` (Chrome) + VAD próprio (`duplex.js`, com barge-in) + Whisper no servidor (`stt_start`) |
| Backend | `src/server.js`: **HTTP cru** (não é Express), `ws` na mesma porta 5070/5443 |

### Achados do backend que decidem a arquitetura

1. **WS exige Origin permitida + cookie de auth** (`httpSecurity.js`: `isAllowedOrigin`, cookie `HttpOnly; SameSite=Strict`). ⇒ o holograma **tem que ser servido pela mesma origem** do backend. Em `vite dev` um proxy reescreve o `Origin`.
2. **Servidor estático quebra em URL de diretório** (`/holo/` → `readFileSync(pasta)` → `EISDIR`) e o `MIME` só cobre `.html .css .js .json .mp3 .png .ico` (demais = `text/plain`). ⇒ entrada é **arquivo** (`/holo.html`), assets em `public/holo/`. Testado: fontes `.woff2` carregam mesmo como `text/plain`. **Recomendação (não feita):** adicionar `.woff2 .svg .glb .wasm .webp` ao `MIME` e fallback de diretório → `index.html`.
3. **TTS chega como WAV base64 *por frase***: `{type:'audio', ttsChunk:true, seq}` … `{type:'tts_done'}`. Não é stream de PCM.
4. **Protocolo de estados do servidor** (usado em `net/protocol.ts`): `thinking`, `update`/`router_status`, `stt_loading|listening|result|cancelled`, `wakeword`, `stream_token`, `audio`, `tts_done`, `response`, `done{cancelled}`, `generation_cancelled`, `error`, `system_alert`, `voice_metrics`.
5. **Não existe evento de memória** (recall/gravação). O painel MEMÓRIA do HUD mostra "sem eventos" — **não inventei dados**.

### Gargalos identificados

| Gargalo | Onde | Impacto | Tratamento |
|---|---|---|---|
| Vão entre chunks TTS (`onended` → novo `Audio`) | `app.js:_playNextAudio` | fala picotada; analyser não é confiável | `AudioBufferSourceNode` agendado no relógio de áudio (`audioEngine.ts`) |
| Áudio↔visual dessincronizado | — | pulso "adianta" a voz (latência de saída 20–100 ms) | histórico de níveis + leitura em `agora − outputLatency` |
| Re-render de React a 60 Hz | risco ao pôr amplitude no estado | mata o FPS | níveis em objeto mutável (`audioBus`/`visual`), lidos no `useFrame`; Zustand só p/ o que a UI precisa |
| CDN (three r128) | `index.html` | falha offline; contra o "local-first" | bundle local, fontes locais (`@fontsource`) |
| Estado do orb por `if/else` no `onmessage` | `app.js:552` | corridas (ordem de chegada decide) | estado = **função de sinais** (`deriveState`) |
| CPU disputada com o LLM | i7-3770S roda Ollama **CPU-only** | UI pesada atrasa inferência | render vai p/ a **GPU (RX 580, ociosa)**; JS por frame ≈ 0,6 ms; DPR/partículas adaptativos |

---

## 2. Respostas às perguntas de clarificação

| Pergunta | Resposta (fonte) |
|---|---|
| Modelo 3D disponível? | **Não** há humanoide (só orbes). ⇒ **busto procedural**; trocar por `.glb` é 1 função (§4.2) |
| Backend expõe áudio por WS? | **Sim**, WAV base64 por frase (`audio`/`seq`/`tts_done`) |
| Navegador alvo | **Chrome/Edge** — o app atual já depende de `webkitSpeechRecognition`. Fallback p/ Whisper do servidor se faltar |
| Hardware | i7-3770S + **RX 580** ⇒ medido: **76 FPS a 1280×800, qualidade `high`** (Chrome headless, D3D11) |
| React vs Next | **React puro + Vite.** SSR não serve a um app 100 % local; Next traria servidor Node extra sem ganho |

**Ainda em aberto (precisa de você):** (a) rosto procedural vs. `.glb` de cabeça real (licença CC0/CC-BY a escolher); (b) versionar `public/holo*` ou gerar no deploy; (c) se o `/holo.html` vira a tela padrão no lugar do `index.html`.

---

## 3. Arquitetura

### 3.1 Pastas

```
samuel-ai/holo/
├─ holo.html · vite.config.ts · tsconfig.json
├─ scripts/clean.mjs            limpa SÓ public/holo (nunca o resto de public/)
├─ tests/protocol.test.mjs      node --test (Node 24 roda .ts direto)
└─ src/
   ├─ state/    deriveState.ts (puro) · SamuelState.ts (Zustand)
   ├─ net/      protocol.ts (puro) · samuelSocket.ts · voiceInput.ts · demo.ts
   ├─ audio/    audioEngine.ts · levels.ts (audioBus) · useAudioReactive.ts
   ├─ hologram/ SamuelHologram.tsx · buildBust.ts · HologramMaterial.ts · visual.ts · stateConfig.ts
   │            Eyes.tsx · ChestCore.tsx · Particles.tsx · Environment.tsx · Effects.tsx
   ├─ shaders/  hologram.{vert,frag} eye.frag core.{vert,frag} halo.{vert,frag} ring.frag
   │            particles.{vert,frag} floor.{vert,frag} backdrop.frag quad.vert
   └─ ui/       CyberpunkHUD.tsx · Panels.tsx · InputBar.tsx · Waveform.tsx · BootSequence.tsx
                DebugPanel.tsx · FallbackFace.tsx · hud.css
```

### 3.2 Responsabilidades e fluxo de dados

```
WS (server.js) ─► protocol.ts (puro) ─► efeitos ─► SamuelState (sinais) ─► deriveState ─► mode
                                          └────────► audioEngine.enqueue(WAV)
TTS WAV ─► decodeAudioData ─► BufferSource (agendado) ─► AnalyserNode ─► destination
                                                              │
   (por frame, useFrame)  audioEngine.sample() ─► RMS/FFT ─► auto-ganho ─► histórico
        ─► leitura atrasada por outputLatency ─► envelope (ataque 25 ms / release 120 ms) ─► audioBus
   mode + audioBus ─► stepVisual: interpola STATE_TARGETS[mode] ─► visual.{core,eye,mouth,glitch…}
        ─► uniforms compartilhados ─► shaders ─► EffectComposer (Bloom · Aberração · Grão · Vinheta)
```

Regras: **React só renderiza o que a UI precisa**; tudo a 60 Hz é mutável e lido no `useFrame`. `stepAudio` é chamado **uma vez por frame** (o histórico de latência e o auto-ganho dependem disso).

### 3.3 Máquina de estados

`error > speaking > thinking > listening > idle`, calculado de **sinais booleanos** independentes (`error`, `speaking`, `thinking`, `listening`). Cada evento liga/desliga o seu sinal; sinais sem evento de fim (erro, wake word) têm **TTL**. `speaking` vem do **motor de áudio** (fila não vazia), não do WS ⇒ não pisca `idle` entre chunks. `audio` recebido já encerra `thinking`.

### 3.4 Fallback

`webgl2Supported()` → senão `FallbackFace` (olhos + núcleo em CSS, **mesmo motor** `stepAudio/stepVisual`). Erro de render no Canvas (`Boundary`) e `webglcontextlost` também caem nele. Chat, voz e painéis não dependem de WebGL. **Verificado:** o Boundary pegou um erro real durante o desenvolvimento e o fallback assumiu.

---

## 4. `<SamuelHologram />` — especificação

### 4.1 Cena (trás → frente)
névoa (`backdrop.frag`) → piso neon com ondas (`floor.frag`) → anel + feixe do projetor → partículas → **busto** (corpo + olhos + núcleo) → reflexo espelhado no piso → pós-processamento.

### 4.2 Geometria (`buildBust.ts`)
Uma `BufferGeometry` com atributo `aPart` (0 cabeça, 1 pescoço, 2 tronco). Cabeça = esfera 176×132 → mandíbula alargada/queixo curto + **18 gaussianas 2D** (`FEATURES`) que esculpem órbitas, nariz, maçãs, lábios, queixo. Devolve também `eyeL/eyeR/corePos` (olhos assentados via `faceSurfaceZ`). **Trocar por um `.glb`:** basta devolver o mesmo `Bust` (geometry com `aPart` + 3 posições).

### 4.3 Shaders
| Shader | Papel |
|---|---|
| `hologram.vert` | respiração (torso > cabeça), **mandíbula** ← `uMouth`, **glitch de fatias** (hash por faixa de y) |
| `hologram.frag` | materialização de baixo p/ cima (`uReveal`), **fresnel**, luz falsa p/ relevo, contornos finos + micro-scanline + feixe varrendo, franja ciano/magenta, luz dos olhos e do núcleo vazando na pele, fenda da boca, dissolução na base |
| `eye.frag` | olho amendoado (pálpebra `uOpen`), íris radial, **pupila `uPupil`**, olhar `uGaze`; cor > 1 ⇒ Bloom |
| `core.frag` | **magma**: fBm 3D animado + veias quentes; `uPulse` único controle |
| `halo.*` / `ring.frag` | brilho volumétrico (1 ponto aditivo) e anel/ondas "magnéticas" |
| `particles.*` | poeira 100 % na GPU; `uConverge` (ouvindo), `uLevel` (sopra p/ fora) |

### 4.4 Olhos vermelhos
Quad aditivo com cor > 1.0 (não é `emissive` PBR): o `Bloom` (threshold 0.62) só "vaza" o que passa do limiar ⇒ olhos e núcleo brilham, o corpo não. 1 draw call por olho, zero luzes reais. Piscada aleatória, sacadas, varredura horizontal ao pensar, strobe no erro.

### 4.5 Pulso do peito
`visual.core = coreBase + coreBeat·heartbeat + coreAudio·nível + coreIrregular·ruído + coreStrobe·strobe`. Cada estado liga as suas fontes (tabela `STATE_TARGETS`): idle = batimento lub-dub; ouvindo = **microfone**; pensando = irregular; **falando = waveform da voz**; erro = strobe. `nível` = `audioBus.level` ∈ [0,1].

### 4.6 Estados e transições
Uma linha por estado em `stateConfig.ts` (cores, olhos, núcleo, scan, glitch, partículas, bloom, aberração, boca, ondas). Transição = amortecimento exponencial `cur += (alvo−cur)(1−e^(−λ·dt))` com `λ` por estado (erro = snap, idle = lento) ⇒ independente de FPS. Toda troca dispara uma **rajada de glitch**.

---

## 5. Áudio reativo

- **Captura:** TTS via `AudioBufferSourceNode` → `AnalyserNode` → `destination`. Microfone: `getUserMedia` → analyser **sem** `destination` (sem eco), aberto só enquanto ouve.
- **Sem dessincronia:** (1) agendamento em `nextStart` do relógio de áudio (sem vãos); (2) compensação de `outputLatency + baseLatency` por histórico; (3) envelope com ataque 25 ms / release 120 ms, em função de `dt` (não `lerp` fixo por frame).
- **Auto-ganho** por pico com decaimento lento e piso (não amplifica ruído): o pulso ocupa 0..1 com qualquer voz/microfone.
- **Barge-in:** `audioEngine.stop()` invalida decodificações em voo (`generation`) e `bargeIn()` avisa o servidor.

---

## 6. UI/UX

Paleta: `#04010a` preto · `#ff2d55` magma · `#19e6ff` ciano · `#ff2bd6` magenta. Fontes **locais**: Orbitron (títulos), Rajdhani (texto), JetBrains Mono (logs). O acento do HUD inteiro muda com o estado (`data-mode`). **Sem `backdrop-filter`** sobre o canvas (recomputaria o blur a cada frame). Layout: cabeçalho · RACIOCÍNIO (esq.) · FERRAMENTAS/TELEMETRIA/MEMÓRIA (dir.) · legendas + entrada com waveform. Boot: [INICIALIZAR] (é o gesto que destrava o `AudioContext`) + checagens **reais** (WebGL2, áudio, WS; offline ⇒ "OFFLINE · MODO DEMO"). Desligar: dissolve de cima p/ baixo.

---

## 7. Plano faseado — situação

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Holograma + shader + 5 estados | ✅ |
| 2 | Áudio reativo (pulso, olhos, boca) | ✅ — verificado só com **fala simulada**; ver §8 |
| 3 | Integração real TTS/STT | 🟡 implementada (WS, fila WAV, STT navegador + Whisper) — **falta teste contra o backend real** |
| 4 | HUD (raciocínio, ferramentas, telemetria) | ✅ · **memória ❌** depende de evento novo no backend (`memory_recall`) |
| 5 | Bloom, glitch, partículas, pós | ✅ (aberração/bloom/grão/vinheta; **sem** `Glitch` do postprocessing — incompatível com convolução) |
| 6 | Performance | 🟡 76 FPS medido; `PerformanceMonitor` rebaixa `high→medium→low`; **não medido** em carga real de LLM |

## 8. Pendências e calibração honestas

- **Nunca rodou com o backend real** (Ollama/Piper/Whisper): protocolo baseado no código do `server.js` e coberto por testes unitários, não por E2E.
- **Sincronia áudio↔visual**: a lógica está correta no papel; a latência de saída real só se mede com áudio de verdade.
- **Rosto procedural é estilizado**, não "HD/4K realista". Realismo sobe com `.glb` de cabeça real + normal map; é decisão sua (§2).
- **Reflexo no piso** fica quase todo fora do quadro (busto perto da base); revisar enquadramento se importar.
- Bundle: 1,24 MB (342 kB gzip) — `three` domina. Code-splitting é possível, sem urgência (uso local).
- `mergeVertices` + 23 k vértices são calculados **uma vez** no boot (custo desprezível medido).

---

## 9. Look ROBÔ + rosto-tela de LEDs (2026-09-20)

Segundo look, **padrão** (`?look=hologram` volta ao busto humano; o painel de debug alterna). Robô de superfície dura em **PBR realista**
(capacete preto brilhante, viseira de vidro, torso em placa, ombros esféricos), inspirado em robôs de serviço — **sem logotipo/texto**;
o símbolo do peito é o núcleo de magma do Samuel. Reflexos vêm de um ambiente neon gerado em runtime (drei `<Environment>` + `Lightformer`).

**Ideia central: o rosto do robô é uma TELA.** A viseira é vidro preto real (`MeshPhysicalMaterial`) e o rosto é luz somada ao emissivo via
`onBeforeCompile` (`shaders/face.glsl`): olhos e boca são SDFs quantizados numa grade de LEDs. Expressões = parâmetros interpolados
(`robot/expressions.ts`), não animação de malha — por isso não dependem do modelo 3D ter morph targets/rig.

| Expressão | Gatilho | Rosto |
|---|---|---|
| neutro / atento | idle / ouvindo (mic vira barras) | olhos retangulares / redondos grandes |
| falando | áudio do TTS tocando | boca = **equalizador de 16 barras** do espectro (lip-sync) |
| pensativo | `thinking` | olhos ciano olhando p/ cima, "· · ·" |
| analisando | evento `update`/`router_status` (2,6 s) | fendas + varredura + retículo |
| imaginando | evento `media_progress` (4 s) | faíscas arco-íris |
| feliz / rindo | emoji/“haha/kkk” no texto da resposta (heurística) | arcos "^ ^", sorriso / boca em D + tremor |
| bravo / falha | `error` (bravo só manual) | olhos inclinados, careta, strobe |

`error` sempre vence qualquer override. Arquivos: `robot/{buildRobot,faceDisplay,expressions,RobotBust}`, `shaders/face.glsl`,
`state/deriveExpression.ts` (puro, testado).

**Verificado (Chrome headless, RX 580):** 76 FPS a 1280×800, todas as expressões renderizam; 12 testes passam; build de produção sem erro.
**Não verificado:** com voz/microfone reais; em 4K; o gatilho de "feliz/rindo" por texto é heurística simples.

### Trazer um .glb de IA (Hunyuan3D-2)
Notebook pronto em `tools/hunyuan3d/samuel_robot_hunyuan3d.ipynb` (Colab/Kaggle, GPU NVIDIA grátis; **não testado por mim**, baseado no README).
Gera só a forma (o holograma/rosto-tela não usam textura). O rosto-tela só precisa de uma região de UV 0..1 sobre a viseira (`buildRobot.visor()` mostra como).
Serviços pagos (Tripo/Meshy/Rodin) **bloqueiam a exportação** no plano grátis — confirmado na prática com o Tripo.

---

## 10. Validação ponta a ponta com o servidor REAL (2026-09-20)

Build de produção servido por `src/server.js` em `http://localhost:5070/holo.html`, Chrome headless (RX 580), mensagem enviada pelo campo de texto do HUD.

| Verificado | Resultado |
|---|---|
| Enlace WS same-origin (sem senha em localhost) | ✅ `ENLACE ATIVO` |
| Fluxo | ✅ `welcome → thinking → stream_token → response → voice_metrics → audio×N → tts_done → done` |
| Estados do rosto | ✅ pensando → falando → idle, alinhados aos eventos |
| Texto na tela | ✅ (bug corrigido: `response` sem streaming era ignorado) |
| Áudio TTS (WAV por frase) + equalizador da boca + waveform | ✅ com voz real |
| Console | ✅ sem erros |
| Latência | 1º token ≈ 0,7–2 s · **1º áudio 17 s a frio → 2,5 s com TTS quente** |

**Bug do servidor encontrado e corrigido:** `src/server.js` servia estáticos com `existsSync` + `readFileSync`; uma URL de PASTA (`/voice`, `/assets`, `/holo`) lançava `EISDIR` fora de try/catch e **derrubava o processo inteiro do Samuel**. Reproduzido com `curl /voice`; corrigido com `statSync(...).isFile()` (pasta cai no fallback `index.html`). Verificado: pastas, arquivos e caminhos inexistentes respondem sem derrubar.

**Achado (não alterado):** o aquecimento do TTS (`warmupTTS`) só roda se o Ollama estiver online (`if (!ok) return;` em `attachWS`). Com o Ollama desligado, a 1ª fala paga ~15 s de partida a frio. Sugestão: desacoplar o warmup do TTS da saúde do Ollama.

**Não testado:** microfone/STT (headless não tem mic), barge-in, HTTPS :5443, wake word, 4K, e o caminho com Ollama ligado.

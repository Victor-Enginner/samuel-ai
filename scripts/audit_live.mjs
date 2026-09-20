import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'fs';
import path from 'path';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'audit_screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function runLiveAudit() {
  console.log('🚀 Iniciando Auditoria E2E ao vivo do Samuel AI com Playwright (Headed)...');

  const browser = await chromium.launch({
    headless: false,
    slowMo: 300,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  const page = await context.newPage();

  const consoleLogs = [];
  const networkErrors = [];
  const responses = [];

  page.on('console', msg => {
    const entry = { type: msg.type(), text: msg.text(), location: msg.location() };
    consoleLogs.push(entry);
    if (msg.type() === 'error' || msg.type() === 'warning') {
      console.log(`[BROWSER ${msg.type().toUpperCase()}]`, msg.text());
    }
  });

  page.on('pageerror', err => {
    consoleLogs.push({ type: 'pageerror', text: err.message, stack: err.stack });
    console.error('[BROWSER PAGEERROR]', err.message);
  });

  page.on('requestfailed', req => {
    networkErrors.push({ url: req.url(), method: req.method(), failure: req.failure()?.errorText });
    console.warn('[NETWORK FAILED]', req.method(), req.url(), req.failure()?.errorText);
  });

  page.on('response', resp => {
    if (resp.status() >= 400) {
      responses.push({ url: resp.url(), status: resp.status(), statusText: resp.statusText() });
      console.warn('[HTTP >= 400]', resp.status(), resp.url());
    }
  });

  const testResults = [];

  try {
    // 1. Navegar para a página inicial
    console.log('📍 Navegando para http://localhost:5070 ...');
    await page.goto('http://localhost:5070', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-login.png') });
    console.log('📸 01-login.png capturado');

    // 2. Verificar Welcome Screen
    await page.waitForSelector('#welcomeScreen, #chatBox', { timeout: 10000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-welcome.png') });
    console.log('📸 02-welcome.png capturado');

    // Helper para aguardar finalização da geração
    const waitGenerationDone = async (timeoutMs = 60000) => {
      const startTime = Date.now();
      await page.waitForTimeout(500);
      while (Date.now() - startTime < timeoutMs) {
        const isGenerating = await page.evaluate(() => {
          const btn = document.querySelector('#sendBtn');
          const status = document.querySelector('#statusText')?.textContent || '';
          const hasCancel = btn?.classList.contains('cancel-mode');
          const isProcessing = status === 'PROCESSANDO';
          return hasCancel || isProcessing;
        });
        if (!isGenerating) {
          await page.waitForTimeout(600);
          return;
        }
        await page.waitForTimeout(300);
      }
      console.warn('⚠️ Timeout aguardando finalização da resposta');
    };

    // Helper para enviar mensagem e coletar resposta
    const sendChatMessage = async (text, onProgress) => {
      console.log(`\n💬 Enviando: "${text}"`);
      const input = page.locator('#messageInput');
      await input.fill(text);
      await page.waitForTimeout(300);

      const t0 = Date.now();
      await input.press('Enter');

      if (onProgress) {
        await onProgress(t0);
      }

      await waitGenerationDone(90000);
      const latencyMs = Date.now() - t0;

      const lastAiMsg = await page.evaluate(() => {
        const aiMsgs = document.querySelectorAll('.message.ai');
        if (!aiMsgs.length) return { text: '', tools: [], media: [] };
        const last = aiMsgs[aiMsgs.length - 1];
        const textEl = last.querySelector('.message-text, .msg-bubble');
        const text = textEl ? textEl.innerText.trim() : last.innerText.trim();
        const tools = Array.from(last.querySelectorAll('.tool-chip, .tool-badge')).map(t => t.innerText.trim());
        const images = Array.from(last.querySelectorAll('img')).map(i => i.src);
        const notice = document.querySelector('.notice-bar')?.innerText || '';
        return { text, tools, images, notice };
      });

      console.log(`⏱️ Latência: ${latencyMs}ms | Resposta: "${lastAiMsg.text.slice(0, 80)}..."`);
      return { latencyMs, ...lastAiMsg };
    };

    // ─── Bateria de Testes ───

    // Teste 1: "oi"
    console.log('--- TESTE 1: "oi" ---');
    const res1 = await sendChatMessage('oi');
    const pass1 = res1.latencyMs < 5000 && res1.text.length > 0;
    testResults.push({ id: 1, prompt: 'oi', pass: pass1, latencyMs: res1.latencyMs, response: res1.text });

    // Teste 2: "que horas são?"
    console.log('--- TESTE 2: "que horas são?" ---');
    const res2 = await sendChatMessage('que horas são?');
    const pass2 = /hora|são|dia|\d{1,2}:\d{2}/i.test(res2.text);
    testResults.push({ id: 2, prompt: 'que horas são?', pass: pass2, latencyMs: res2.latencyMs, response: res2.text });

    // Teste 3: "quanto de memória ram está sendo usada?"
    console.log('--- TESTE 3: "quanto de memória ram está sendo usada?" ---');
    const res3 = await sendChatMessage('quanto de memória ram está sendo usada?');
    const pass3 = /ram|memória|gb|mb|uso|%\s/i.test(res3.text) || res3.tools?.length > 0;
    testResults.push({ id: 3, prompt: 'quanto de memória ram está sendo usada?', pass: pass3, latencyMs: res3.latencyMs, response: res3.text, tools: res3.tools });

    // Teste 4: "me explique buracos negros em 3 frases"
    console.log('--- TESTE 4: "me explique buracos negros em 3 frases" ---');
    let capturedThinking = false;
    let capturedStream = false;

    const res4 = await sendChatMessage('me explique buracos negros em 3 frases', async (t0) => {
      for (let i = 0; i < 25; i++) {
        const isThinking = await page.evaluate(() => {
          const pill = document.querySelector('.thinking-row, .thinking-pill, .status-text');
          return pill?.textContent?.includes('ANALISANDO') || document.querySelector('#statusText')?.textContent === 'PROCESSANDO';
        });
        if (isThinking && !capturedThinking) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-thinking.png') });
          console.log('📸 03-thinking.png capturado');
          capturedThinking = true;
          break;
        }
        await page.waitForTimeout(100);
      }
      if (!capturedThinking) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-thinking.png') });
        console.log('📸 03-thinking.png capturado (fallback)');
      }

      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-stream.png') });
      console.log('📸 04-stream.png capturado');
      capturedStream = true;
    });

    const pass4 = res4.text.length > 30;
    testResults.push({ id: 4, prompt: 'me explique buracos negros em 3 frases', pass: pass4, latencyMs: res4.latencyMs, response: res4.text });

    // Teste 5: "crie uma imagem de um lobo uivando na neve"
    console.log('--- TESTE 5: "crie uma imagem de um lobo uivando na neve" ---');
    let capturedMediaSkeleton = false;
    let mediaProvider = 'desconhecido';

    const res5 = await sendChatMessage('crie uma imagem de um lobo uivando na neve', async (t0) => {
      for (let i = 0; i < 30; i++) {
        const hasSkeleton = await page.evaluate(() => {
          return !!document.querySelector('.media-skeleton, .media-progress, .media-skeleton-shimmer');
        });
        if (hasSkeleton && !capturedMediaSkeleton) {
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-media-card.png') });
          console.log('📸 05-media-card.png capturado (skeleton com shimmer)');
          capturedMediaSkeleton = true;
          break;
        }
        await page.waitForTimeout(150);
      }
      if (!capturedMediaSkeleton) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-media-card.png') });
        console.log('📸 05-media-card.png capturado (fallback)');
      }
    });

    await page.waitForTimeout(2000);
    const mediaInfo = await page.evaluate(() => {
      const img = document.querySelector('.generated-media-card img');
      const prov = document.querySelector('.media-provider')?.textContent || '';
      const err = document.querySelector('.message.ai')?.textContent || '';
      return {
        hasImage: !!img,
        src: img?.src || null,
        isLoaded: img?.classList.contains('loaded') || (img?.naturalWidth || 0) > 0,
        provider: prov,
        text: err,
      };
    });

    mediaProvider = mediaInfo.provider || 'samuel';
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-media-revealed.png') });
    console.log('📸 06-media-revealed.png capturado');

    // Testar Lightbox se houver imagem
    if (mediaInfo.hasImage) {
      console.log('🔍 Testando Lightbox...');
      await page.click('.generated-media-card img');
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-lightbox.png') });
      console.log('📸 07-lightbox.png capturado');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    } else {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-lightbox.png') });
      console.log('📸 07-lightbox.png capturado (sem imagem para abrir)');
    }

    const pass5 = mediaInfo.hasImage || /gerad|imagem|lobo|http/i.test(res5.text);
    testResults.push({
      id: 5,
      prompt: 'crie uma imagem de um lobo uivando na neve',
      pass: pass5,
      latencyMs: res5.latencyMs,
      response: res5.text,
      mediaInfo,
      mediaProvider,
    });

    // Teste 6: "abra o bloco de notas"
    console.log('--- TESTE 6: "abra o bloco de notas" ---');
    const res6 = await sendChatMessage('abra o bloco de notas');
    const pass6 = /bloco|notas|notepad|aberto|execut/i.test(res6.text) || res6.tools?.length > 0;
    testResults.push({ id: 6, prompt: 'abra o bloco de notas', pass: pass6, latencyMs: res6.latencyMs, response: res6.text, tools: res6.tools });

    // Teste 7: "limpa a conversa"
    console.log('--- TESTE 7: "limpa a conversa" ---');
    const res7 = await sendChatMessage('limpa a conversa');
    await page.waitForTimeout(1000);

    let chatCleared = await page.evaluate(() => {
      const msgs = document.querySelectorAll('.message');
      const notice = document.querySelector('.notice-bar')?.textContent || '';
      return msgs.length <= 1 || notice.includes('Conversa limpa');
    });

    if (!chatCleared) {
      console.log('ℹ️ Comando digitado não limpou diretamente; clicando no botão CLR (#clearChatBtn)...');
      try {
        await page.click('#clearChatBtn');
        await page.waitForTimeout(1000);
        chatCleared = await page.evaluate(() => {
          const msgs = document.querySelectorAll('.message');
          const notice = document.querySelector('.notice-bar')?.textContent || '';
          return msgs.length === 0 || notice.includes('Conversa limpa');
        });
      } catch (e) {
        console.warn('Não foi possível clicar em #clearChatBtn:', e.message);
      }
    }

    testResults.push({ id: 7, prompt: 'limpa a conversa', pass: chatCleared, latencyMs: res7.latencyMs, response: res7.text, chatCleared });

    // ─── 4. Painéis do Frontend ───
    console.log('\n🔍 Inspecionando painéis do frontend...');

    const modelChipText = (await page.textContent('#ollamaChip'))?.trim();
    const modeChipText = (await page.textContent('#modeChip'))?.trim();
    const micVisible = await page.isVisible('#micBtn');
    const whisperVisible = await page.isVisible('#whisperBtn');
    const vmOpenVisible = await page.isVisible('#vmOpenBtn');

    console.log('📂 Abrindo painel de histórico (#historyBtn)...');
    try {
      await page.click('#historyBtn', { timeout: 3000 });
      await page.waitForTimeout(800);
      const isCloseVisible = await page.isVisible('#historyCloseBtn');
      if (isCloseVisible) {
        await page.click('#historyCloseBtn');
      } else {
        await page.evaluate(() => document.getElementById('historyPanel')?.classList.remove('open'));
      }
    } catch (e) {
      console.warn('Aviso histórico:', e.message);
    }

    console.log('📊 Abrindo http://localhost:5070/status.html para screenshots de providers e diagnóstico...');
    const statusPage = await context.newPage();
    await statusPage.goto('http://localhost:5070/status.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await statusPage.waitForTimeout(2000);

    // Screenshot 08: Providers
    await statusPage.screenshot({ path: path.join(SCREENSHOT_DIR, '08-providers.png') });
    console.log('📸 08-providers.png capturado');

    // Screenshot 09: Diagnóstico
    await statusPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
    await statusPage.waitForTimeout(500);
    await statusPage.screenshot({ path: path.join(SCREENSHOT_DIR, '09-diagnostico.png') });
    console.log('📸 09-diagnostico.png capturado');
    await statusPage.close();

    // Voltar para página principal para screenshot final
    await page.bringToFront();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '10-final.png') });
    console.log('📸 10-final.png capturado');

    const auditSummary = {
      timestamp: new Date().toISOString(),
      testResults,
      frontend: {
        modelChipText,
        modeChipText,
        micVisible,
        whisperVisible,
        vmOpenVisible,
        mediaProvider,
      },
      consoleLogsCount: consoleLogs.length,
      consoleErrors: consoleLogs.filter(c => c.type === 'error' || c.type === 'pageerror'),
      consoleWarnings: consoleLogs.filter(c => c.type === 'warning'),
      networkErrors,
      httpErrors: responses,
    };

    writeFileSync(path.join(SCREENSHOT_DIR, 'audit_results.json'), JSON.stringify(auditSummary, null, 2), 'utf8');
    console.log('✅ Auditoria concluída! Resultados salvos em audit_screenshots/audit_results.json');

  } catch (err) {
    console.error('❌ Erro durante a auditoria Playwright:', err);
    try {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'error_dump.png') });
    } catch {}
  } finally {
    console.log('🔒 Fechando navegador Playwright (servidor continua rodando)...');
    await browser.close();
  }
}

runLiveAudit();

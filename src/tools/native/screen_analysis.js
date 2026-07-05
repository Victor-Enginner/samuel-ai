/**
 * Tool: screen_analysis
 * Captura a tela do usuário e analisa com visão de IA.
 * "O que tem na minha tela?" / "Analisa o que está aberto" / "Lê o erro na tela"
 */

import { exec }         from 'child_process';
import { promisify }    from 'util';
import { existsSync,
         readFileSync,
         unlinkSync }   from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID }    from 'crypto';
import { callLLMText }   from '../../llm/router.js';

const execAsync = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP_DIR   = join(__dirname, '..', '..', '..', 'data', 'tts'); // reusa pasta temp

const SCREENSHOT_PY = `
import sys, os, base64
sys.stdout.reconfigure(encoding='utf-8')
out = sys.argv[1]
try:
    import pyautogui
    img = pyautogui.screenshot()
    img.save(out, 'PNG')
    print('OK:' + out)
except ImportError:
    try:
        from PIL import ImageGrab
        img = ImageGrab.grab()
        img.save(out, 'PNG')
        print('OK:' + out)
    except Exception as e:
        print('ERR:' + str(e))
except Exception as e:
    print('ERR:' + str(e))
`;

export default {
  name: 'screen_analysis',
  description: 'Captura a tela do usuário e analisa o conteúdo com IA. Use quando o usuário perguntar "o que tem na tela", "analisa o que está aberto", "lê esse erro", "descreve a janela".',
  parameters: {
    type: 'object',
    properties: {
      pergunta: {
        type: 'string',
        description: 'O que você quer saber sobre a tela. Ex: "o que está aberto?", "qual o erro?", "descreve o que vê".',
      },
      foco: {
        type: 'string',
        enum: ['geral', 'texto', 'erros', 'ui', 'codigo'],
        description: 'Foco da análise. geral=descrição completa, texto=lê textos, erros=detecta erros, ui=descreve interface, codigo=lê código.',
      },
    },
    required: ['pergunta'],
  },

  async execute({ pergunta = 'O que está na tela?', foco = 'geral' }) {
    const outFile = join(TMP_DIR, `screen_${randomUUID()}.png`);

    // ── 1. Captura screenshot ──────────────────────────────────────────────
    let imgBase64 = null;
    let captureErr = null;

    try {
      const pyCode = SCREENSHOT_PY.replace(/\n/g, '; ');
      const { stdout } = await execAsync(
        `py -c "${pyCode.replace(/"/g, "'")}" "${outFile}"`,
        { env: { ...process.env, PYTHONUTF8: '1' }, timeout: 10000 }
      );

      const ok = stdout.split('\n').find(l => l.startsWith('OK:'));
      if (ok && existsSync(outFile)) {
        imgBase64 = readFileSync(outFile).toString('base64');
      } else {
        captureErr = stdout.includes('ERR:') ? stdout.split('ERR:')[1]?.trim() : 'Screenshot falhou';
      }
    } catch (e) {
      captureErr = e.message?.slice(0, 120);
    } finally {
      try { if (existsSync(outFile)) unlinkSync(outFile); } catch { /**/ }
    }

    if (!imgBase64) {
      return {
        error: true,
        message: `Não consegui capturar a tela. ${captureErr || ''}\nDica: instale pyautogui — execute: pip install pyautogui pillow`,
      };
    }

    // ── 2. Analisa com LLM de visão ───────────────────────────────────────
    const FOCUS_HINTS = {
      geral:   'Descreva o que vê na tela de forma completa mas concisa.',
      texto:   'Leia e transcreva todos os textos visíveis na tela.',
      erros:   'Identifique erros, avisos ou mensagens de problema na tela.',
      ui:      'Descreva a interface: janelas abertas, menus, botões visíveis.',
      codigo:  'Leia o código visível na tela e descreva sua funcionalidade.',
    };

    const systemPrompt = `Você é um assistente de visão computacional integrado ao Samuel AI, assistente local do usuário.
Analise a imagem da tela do usuário e responda à pergunta dele em português brasileiro.
${FOCUS_HINTS[foco] || FOCUS_HINTS.geral}
Seja direto e útil. Não mencione que está analisando uma imagem — apenas responda naturalmente.`;

    try {
      // Monta mensagem com imagem (formato OpenAI vision)
      const messages = [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${imgBase64}` } },
            { type: 'text', text: pergunta },
          ],
        },
      ];

      // Usa profile 'vision': tenta ollama_vision (llava local) → Gemini Flash → Llama4 Maverick
      const result = await import('../../llm/router.js').then(m => m.callLLM({
        messages,
        maxTokens: 1024,
        hints: { profile: 'vision' },
      }));

      return {
        success: true,
        analise: result.content || 'Não consegui analisar a imagem.',
        message: result.content || 'Não consegui analisar a imagem.',
      };
    } catch (e) {
      return {
        error: true,
        message: `Screenshot capturado mas análise falhou: ${e.message?.slice(0, 120)}`,
      };
    }
  },
};

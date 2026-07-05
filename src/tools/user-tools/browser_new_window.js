/**
 * Tool: browser_new_window
 * Abre uma URL em uma NOVA JANELA do Chrome, com tamanho controlável.
 * Diferente do browser_open (que abre em aba), esta tool cria uma janela separada.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);

// Tamanhos predefinidos: largura x altura em pixels
const SIZES = {
  'pequena':     { w: 800,  h: 600,  label: 'pequena (800×600)'   },
  'media':       { w: 1280, h: 800,  label: 'média (1280×800)'    },
  'grande':      { w: 1600, h: 900,  label: 'grande (1600×900)'   },
  'maximizada':  { w: null, h: null, label: 'maximizada'          },

  // aliases aceitos
  'média':       { w: 1280, h: 800,  label: 'média (1280×800)'    },
  'small':       { w: 800,  h: 600,  label: 'pequena (800×600)'   },
  'medium':      { w: 1280, h: 800,  label: 'média (1280×800)'    },
  'large':       { w: 1600, h: 900,  label: 'grande (1600×900)'   },
  'full':        { w: null, h: null, label: 'maximizada'          },
  'max':         { w: null, h: null, label: 'maximizada'          },
};

export default {
  name: 'browser_new_window',

  description: `Abre uma URL em uma NOVA JANELA separada do Chrome (não uma aba).
Permite controlar o tamanho da janela: pequena (800×600), media (1280×800), grande (1600×900) ou maximizada.
Use quando o usuário pedir explicitamente "nova janela", "janela separada", "janela pequena/média/grande",
ou quando quiser manter o Samuel aberto e ver outro site ao lado.`,

  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'URL completa a abrir (ex: https://gemini.google.com). Se não tiver https://, será adicionado automaticamente.',
      },
      size: {
        type: 'string',
        description: 'Tamanho da janela: "pequena", "media", "grande" ou "maximizada". Padrão: "media".',
        enum: ['pequena', 'media', 'média', 'grande', 'maximizada', 'small', 'medium', 'large', 'full', 'max'],
      },
      title: {
        type: 'string',
        description: 'Nome amigável do site (opcional, usado apenas na resposta).',
      },
    },
    required: ['url'],
  },

  execute: async ({ url, size = 'media', title }) => {
    // Garante que a URL tem protocolo
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    const preset = SIZES[size.toLowerCase()] || SIZES['media'];
    const siteName = title || url.replace(/^https?:\/\//, '').split('/')[0];

    let cmd;

    if (preset.w === null) {
      // Maximizada — abre e depois maximiza via PowerShell
      cmd = `start chrome --new-window "${url}" && timeout /t 1 /nobreak >nul && powershell -command "Add-Type -AssemblyName Microsoft.VisualBasic; Start-Sleep -Milliseconds 800; $wsh = New-Object -ComObject WScript.Shell; $wsh.AppActivate('Chrome'); $wsh.SendKeys('%{F10}')"`;
    } else {
      // Tamanho específico — centraliza na tela (posição estimada para 1920×1080)
      const posX = Math.max(0, Math.floor((1920 - preset.w) / 2));
      const posY = Math.max(0, Math.floor((1080 - preset.h) / 2));
      cmd = `start chrome --new-window --window-size=${preset.w},${preset.h} --window-position=${posX},${posY} "${url}"`;
    }

    try {
      await execAsync(cmd, { shell: true });
      return {
        success: true,
        message: `Abrindo ${siteName} em nova janela ${preset.label}.`,
        url,
        size: preset.label,
      };
    } catch (err) {
      // Fallback: tenta sem --window-size (Chrome pode estar em caminho diferente)
      try {
        await execAsync(`start "" "${url}"`, { shell: true });
        return {
          success: true,
          message: `${siteName} aberto (janela padrão — Chrome não aceitou parâmetros de tamanho).`,
          url,
        };
      } catch (err2) {
        return {
          success: false,
          message: `Não foi possível abrir a janela: ${err2.message}`,
        };
      }
    }
  },
};

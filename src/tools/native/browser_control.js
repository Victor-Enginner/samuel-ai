/**
 * browser_control — Automação real de browser via Playwright
 * Samuel pode navegar, clicar, preencher forms, extrair texto, tirar screenshot
 */

let _browser = null;
let _page    = null;

async function getBrowser() {
  if (_browser?.isConnected()) return _browser;
  const { chromium } = await import('playwright');
  _browser = await chromium.launch({ headless: false, slowMo: 50 });
  return _browser;
}

async function getPage() {
  const browser = await getBrowser();
  if (!_page || _page.isClosed()) {
    const ctx = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      viewport:  { width: 1280, height: 800 },
    });
    _page = await ctx.newPage();
  }
  return _page;
}

export default {
  name: 'browser_control',
  description: 'Controla o navegador: abre URLs, clica em elementos, preenche formulários, extrai texto de páginas, tira screenshots. Use para automação real de tarefas no browser.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['navigate', 'click', 'fill', 'extract_text', 'screenshot', 'get_title', 'close'],
        description: 'Ação a executar: navigate=abre URL, click=clica em elemento, fill=preenche campo, extract_text=extrai texto da página, screenshot=captura tela, get_title=retorna título, close=fecha browser',
      },
      url: {
        type: 'string',
        description: 'URL para navegar (action: navigate)',
      },
      selector: {
        type: 'string',
        description: 'Seletor CSS ou texto do elemento para click/fill (ex: "button[type=submit]", "text=Entrar")',
      },
      text: {
        type: 'string',
        description: 'Texto para preencher no campo (action: fill)',
      },
    },
    required: ['action'],
  },

  async execute({ action, url, selector, text }) {
    try {
      if (action === 'close') {
        if (_browser) { await _browser.close(); _browser = null; _page = null; }
        return { success: true, message: 'Browser fechado.' };
      }

      const page = await getPage();

      switch (action) {
        case 'navigate': {
          if (!url) return { success: false, error: 'URL não fornecida' };
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
          const title = await page.title();
          return { success: true, title, url: page.url() };
        }

        case 'get_title': {
          const title = await page.title();
          return { success: true, title, url: page.url() };
        }

        case 'click': {
          if (!selector) return { success: false, error: 'Selector não fornecido' };
          await page.click(selector, { timeout: 8000 });
          await page.waitForTimeout(500);
          return { success: true, message: `Clicou em: ${selector}` };
        }

        case 'fill': {
          if (!selector || text === undefined) return { success: false, error: 'Selector e text são obrigatórios' };
          await page.fill(selector, text, { timeout: 8000 });
          return { success: true, message: `Preencheu "${selector}" com "${text}"` };
        }

        case 'extract_text': {
          // Extrai texto visível da página (sem scripts/styles)
          const content = await page.evaluate(() => {
            const el = document.body.cloneNode(true);
            el.querySelectorAll('script,style,nav,footer,header').forEach(e => e.remove());
            return el.innerText?.replace(/\s+/g, ' ').trim().slice(0, 3000) || '';
          });
          const title = await page.title();
          return { success: true, title, url: page.url(), text: content };
        }

        case 'screenshot': {
          const path = `data/screenshots/screenshot_${Date.now()}.png`;
          const { mkdirSync } = await import('fs');
          mkdirSync('data/screenshots', { recursive: true });
          await page.screenshot({ path, fullPage: false });
          return { success: true, path, message: `Screenshot salvo em ${path}` };
        }

        default:
          return { success: false, error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
};

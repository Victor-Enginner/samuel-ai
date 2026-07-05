/**
 * Navegador assistido com login humano.
 * Abre sites no navegador padrao e registra estado de "aguardando login" por sessao.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import { sessions } from '../memory/index.js';

const execAsync = promisify(exec);
const PENDING_KEY = 'assisted_browser_pending';

export const ASSISTED_SITES = {
  pesquisa: {
    youtube: 'https://www.youtube.com',
    google: 'https://www.google.com',
    perplexity: 'https://www.perplexity.ai',
    notion: 'https://www.notion.so',
  },
  imagem: {
    krea: 'https://www.krea.ai',
    leonardo: 'https://leonardo.ai',
    ideogram: 'https://ideogram.ai',
    chatgpt: 'https://chatgpt.com',
    midjourney: 'https://www.midjourney.com',
    seaart: 'https://www.seaart.ai',
    tensorart: 'https://tensor.art',
  },
  video: {
    runway: 'https://runwayml.com',
    krea_video: 'https://www.krea.ai/video',
    kling: 'https://klingai.com',
    pika: 'https://pika.art',
    luma: 'https://lumalabs.ai/dream-machine',
  },
  voz: {
    elevenlabs: 'https://elevenlabs.io',
    playht: 'https://play.ht',
    capcut: 'https://www.capcut.com',
  },
  edicao: {
    capcut: 'https://www.capcut.com',
  },
  publicacao: {
    youtube_studio: 'https://studio.youtube.com',
  },
};

function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function listAssistedSites() {
  return ASSISTED_SITES;
}

export function resolveAssistedSite(siteOrUrl) {
  const raw = String(siteOrUrl || '').trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw) || raw.includes('.')) {
    return {
      name: raw,
      url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`,
      category: 'custom',
    };
  }

  const key = normalizeName(raw);
  for (const [category, sites] of Object.entries(ASSISTED_SITES)) {
    if (sites[key]) return { name: key, url: sites[key], category };
  }
  return null;
}

export async function openAssistedSite({ sessionId, site, objetivo = '', requerLogin = true }) {
  const resolved = resolveAssistedSite(site);
  if (!resolved) {
    return {
      success: false,
      error: `Nao conheco o site "${site}". Use uma URL completa ou um nome conhecido.`,
      knownSites: ASSISTED_SITES,
    };
  }

  await execAsync(`start "" "${resolved.url}"`, { shell: true });

  const pending = {
    site: resolved.name,
    url: resolved.url,
    category: resolved.category,
    objetivo,
    createdAt: Date.now(),
    requiresHumanLogin: !!requerLogin,
  };

  if (sessionId && requerLogin) {
    sessions.set(sessionId, PENDING_KEY, pending);
  }

  return {
    success: true,
    ...pending,
    message: requerLogin
      ? `Abri ${resolved.url}. Senhor, entre na sua conta por favor. Quando terminar, diga "pronto" para continuarmos.`
      : `Abri ${resolved.url}.`,
  };
}

export function getPendingAssistedLogin(sessionId) {
  if (!sessionId) return null;
  return sessions.get(sessionId, PENDING_KEY);
}

export function continueAfterHumanLogin(sessionId) {
  const pending = getPendingAssistedLogin(sessionId);
  if (!pending) {
    return { success: false, error: 'Nao ha login assistido pendente nesta sessao.' };
  }
  sessions.set(sessionId, PENDING_KEY, null);
  return {
    success: true,
    pending,
    message: `Perfeito. Vou continuar o fluxo usando ${pending.url}.`,
  };
}

export function cancelAssistedLogin(sessionId) {
  const pending = getPendingAssistedLogin(sessionId);
  sessions.set(sessionId, PENDING_KEY, null);
  return {
    success: true,
    pending,
    message: pending ? `Fluxo com ${pending.url} cancelado.` : 'Nao havia login pendente.',
  };
}

/**
 * Tool: public_apis
 * Pilar 6 — APIs Públicas Gratuitas (Zero Custo de LLM)
 *
 * Divisão de responsabilidades (compatível com public_apis_v2.js do Cline):
 *   - ESTA tool: cotacao, cripto (CoinGecko), clima com geocoding real,
 *     ip_info (HTTPS), noticias_tech (HackerNews), noticias_br (G1) + cache TTL.
 *   - public_apis_v2: feriados, CEP, FIPE, Wikipedia, dicionário.
 * Nenhuma ação se sobrepõe — a poda semântica de tools escolhe sem ambiguidade.
 */

import http from 'http';
import https from 'https';

function fetchJson(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': 'Samuel-AI/1.0' } }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error('Timeout de requisição'));
    });
  });
}

// ─── Cache TTL (Auditoria 2026-09-16): evita fetch repetido em minutos ───────
const _cache = new Map(); // chave → { value, expiresAt }
const CACHE_TTL_MS = {
  cotacao: 60_000,        // AwesomeAPI atualiza ~30s
  clima: 10 * 60_000,     // 10min
  ip_info: 5 * 60_000,    // 5min
  cripto: 60_000,
  noticias_tech: 5 * 60_000,
  noticias_br: 5 * 60_000,
  geo: 24 * 3600_000,
};

async function fetchCached(key, ttlMs, fetcher) {
  const now = Date.now();
  const hit = _cache.get(key);
  const withFlag = (v, cached) => (Array.isArray(v) ? Object.assign([...v], { _cached: cached }) : { ...(v || {}), _cached: cached });
  if (hit && now < hit.expiresAt) return withFlag(hit.value, true);
  const value = await fetcher();
  _cache.set(key, { value, expiresAt: now + ttlMs });
  if (_cache.size > 200) _cache.clear(); // proteção simples contra crescimento
  return withFlag(value, false);
}

export async function runPublicApis({ action = 'cotacao', cidade = 'Sao Paulo', moeda = 'USD' } = {}) {
  try {
    switch (action) {
      case 'cotacao': {
        const data = await fetchCached('cotacao', CACHE_TTL_MS.cotacao, async () => {
          const url = 'https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,BTC-BRL,ETH-BRL';
          const d = await fetchJson(url);
          return {
            rates: {
              USD: d.USDBRL ? parseFloat(d.USDBRL.bid).toFixed(2) : 'N/A',
              EUR: d.EURBRL ? parseFloat(d.EURBRL.bid).toFixed(2) : 'N/A',
              BTC: d.BTCBRL ? parseFloat(d.BTCBRL.bid).toLocaleString('pt-BR') : 'N/A',
              ETH: d.ETHBRL ? parseFloat(d.ETHBRL.bid).toLocaleString('pt-BR') : 'N/A',
            },
          };
        });
        return {
          success: true,
          action,
          rates: data.rates,
          _cached: !!data._cached,
          message: `Cotações em tempo real: US$ 1 = R$ ${data.rates.USD} | € 1 = R$ ${data.rates.EUR} | Bitcoin = R$ ${data.rates.BTC}.`
        };
      }

      case 'cripto': {
        const coin = String(moeda || 'bitcoin').toLowerCase();
        const data = await fetchCached(`cripto_${coin}`, CACHE_TTL_MS.cripto, async () => {
          const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coin)}&vs_currencies=brl,usd&include_24hr_change=true`;
          return fetchJson(url);
        });
        const entry = data[coin];
        if (!entry) return { success: false, action, error: `Criptomoeda "${coin}" não encontrada. Use o id da CoinGecko (ex: bitcoin, ethereum, solana).` };
        const brl = entry.brl?.toLocaleString('pt-BR');
        const chg = typeof entry.brl_24h_change === 'number' ? `${entry.brl_24h_change >= 0 ? '+' : ''}${entry.brl_24h_change.toFixed(2)}%` : '';
        return {
          success: true, action, coin,
          priceBRL: entry.brl, priceUSD: entry.usd,
          change24h: entry.brl_24h_change,
          message: `${coin} agora: R$ ${brl}${chg ? ` (${chg} em 24h)` : ''}.`
        };
      }

      case 'clima': {
        // Geocodificação REAL via Open-Meteo Geocoding API (antes eram 4 cidades hardcoded)
        const norm = String(cidade || '').trim();
        const geoKey = `geo_${norm.toLowerCase()}`;
        const geo = await fetchCached(geoKey, CACHE_TTL_MS.geo, async () => {
          const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(norm)}&count=1&language=pt&format=json`;
          return fetchJson(url);
        });
        const place = geo.results?.[0];
        if (!place) return { success: false, action, error: `Cidade "${cidade}" não encontrada.` };

        const wxKey = `clima_${place.latitude}_${place.longitude}`;
        const data = await fetchCached(wxKey, CACHE_TTL_MS.clima, async () => {
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current_weather=true`;
          return fetchJson(url);
        });
        const current = data.current_weather || {};
        const wmo = { 0: 'céu limpo', 1: 'predominantemente limpo', 2: 'parcialmente nublado', 3: 'nublado', 45: 'nevoeiro', 51: 'garoa', 61: 'chuva fraca', 63: 'chuva', 65: 'chuva forte', 71: 'neve', 80: 'pancadas de chuva', 95: 'tempestade' };
        const desc = wmo[current.weathercode] || '';
        return {
          success: true,
          action,
          city: place.name,
          state: place.admin1 || '',
          temp: current.temperature,
          windspeed: current.windspeed,
          weathercode: current.weathercode,
          _cached: !!data._cached,
          message: `Clima atual em ${place.name}${place.admin1 ? `, ${place.admin1}` : ''}: ${current.temperature}°C${desc ? `, ${desc}` : ''}, vento a ${current.windspeed} km/h.`
        };
      }

      case 'ip_info': {
        // HTTPS agora (antes era http://ip-api.com — dados de IP em claro)
        const data = await fetchCached('ip_info', CACHE_TTL_MS.ip_info, async () => fetchJson('https://ipwho.is/'));
        if (data.success === false) return { success: false, action, error: 'Não consegui consultar o IP público.' };
        return {
          success: true,
          action,
          ip: data.ip,
          country: data.country,
          city: data.city,
          isp: data.connection?.isp || data.connection?.org || '',
          message: `IP Público: ${data.ip} (${data.city}, ${data.country}) — Provedor: ${data.connection?.isp || data.connection?.org || 'desconhecido'}.`
        };
      }

      case 'noticias_tech': {
        const stories = await fetchCached('noticias_tech', CACHE_TTL_MS.noticias_tech, async () => {
          const ids = await fetchJson('https://hacker-news.firebaseio.com/v0/topstories.json');
          const top = ids.slice(0, 5);
          const out = [];
          for (const id of top) {
            try {
              const item = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
              if (item && item.title) out.push({ title: item.title, url: item.url });
            } catch { /* ok */ }
          }
          return out;
        });
        const newsText = stories.map((s, i) => `${i + 1}. ${s.title}`).join(' | ');
        return { success: true, action, stories, message: `Principais notícias tech: ${newsText}` };
      }

      case 'noticias_br': {
        // RSS da BBC Brasil (XML real com CDATA — o G1 serve HTML no endpoint /rss/)
        const items = await fetchCached('noticias_br', CACHE_TTL_MS.noticias_br, async () => {
          const xml = await new Promise((resolve, reject) => {
            const req = https.get('https://feeds.bbci.co.uk/portuguese/rss.xml', { headers: { 'User-Agent': 'Samuel-AI/1.0' } }, (res) => {
              let body = '';
              res.on('data', c => body += c);
              res.on('end', () => resolve(body));
            });
            req.on('error', reject);
            req.setTimeout(8000, () => { req.destroy(); reject(new Error('Timeout')); });
          });
          const titles = [...xml.matchAll(/<title><!\[CDATA\[(.+?)\]\]><\/title>/g)].map(m => m[1]).slice(1, 6);
          if (titles.length === 0) throw new Error('RSS sem manchetes (formato inesperado)'); // não cacheia vazio
          return titles.map(t => ({ title: t }));
        });
        if (items.length === 0) return { success: false, action, error: 'Não consegui ler as notícias agora.' };
        const newsText = items.map((s, i) => `${i + 1}. ${s.title}`).join(' | ');
        return { success: true, action, stories: items, message: `Principais notícias do Brasil e do mundo (BBC Brasil): ${newsText}` };
      }

      // Ações wiki/dicionario/cep/feriado vivem em public_apis_v2.js (sem duplicação)

      default:
        return { success: false, action, error: `Ação "${action}" não reconhecida.` };
    }
  } catch (error) {
    return { success: false, action, error: error.message };
  }
}

export default {
  name: 'public_apis',
  description: 'Dados em tempo real sem custo de LLM: cotações (dólar, euro, bitcoin), cripto qualquer moeda (CoinGecko), clima de QUALQUER cidade (geocoding real), meu IP, notícias tech (HackerNews) e notícias do Brasil (G1).',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação: "cotacao", "cripto" (qualquer moeda via id CoinGecko), "clima" (qualquer cidade), "ip_info", "noticias_tech" ou "noticias_br".',
        enum: ['cotacao', 'cripto', 'clima', 'ip_info', 'noticias_tech', 'noticias_br']
      },
      cidade: {
        type: 'string',
        description: 'Cidade para clima (ex: "Bonito", "Porto Alegre"). Qualquer cidade do mundo via geocoding.'
      },
      moeda: {
        type: 'string',
        description: 'Id da criptomoeda para a ação cripto (ex: bitcoin, ethereum, solana).'
      }
    },
    required: ['action']
  },

  async execute({ action, cidade, moeda }) {
    return await runPublicApis({ action, cidade, moeda });
  }
};

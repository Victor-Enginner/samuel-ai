/**
 * Tool: public_apis
 * Pilar 6 — Expansão de APIs Públicas Gratuitas (Zero Custo de LLM)
 * Fornece dados em tempo real para o Samuel AI: cotações de moedas/cripto, previsão do tempo,
 * geolocalização de IP e notícias tech sem consumir cota de tokens.
 * Inspirado em public-apis/public-apis.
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

export async function runPublicApis({ action = 'cotacao', cidade = 'Sao Paulo', moeda = 'USD' } = {}) {
  try {
    switch (action) {
      case 'cotacao': {
        const url = 'https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,BTC-BRL,ETH-BRL';
        const data = await fetchJson(url);
        
        const usd = data.USDBRL ? parseFloat(data.USDBRL.bid).toFixed(2) : 'N/A';
        const eur = data.EURBRL ? parseFloat(data.EURBRL.bid).toFixed(2) : 'N/A';
        const btc = data.BTCBRL ? parseFloat(data.BTCBRL.bid).toLocaleString('pt-BR') : 'N/A';

        return {
          success: true,
          action,
          rates: { USD: usd, EUR: eur, BTC: btc },
          message: `Cotações em tempo real: US$ 1 = R$ ${usd} | € 1 = R$ ${eur} | Bitcoin = R$ ${btc}.`
        };
      }

      case 'clima': {
        // Open-Meteo API (São Paulo como padrão ou geocodificação simplificada)
        const coords = {
          'sao paulo': { lat: -23.55, lon: -46.63, name: 'São Paulo' },
          'rio de janeiro': { lat: -22.90, lon: -43.20, name: 'Rio de Janeiro' },
          'brasilia': { lat: -15.78, lon: -47.92, name: 'Brasília' },
          'curitiba': { lat: -25.42, lon: -49.27, name: 'Curitiba' }
        };

        const cityKey = cidade.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        const target = coords[cityKey] || coords['sao paulo'];

        const url = `https://api.open-meteo.com/v1/forecast?latitude=${target.lat}&longitude=${target.lon}&current_weather=true`;
        const data = await fetchJson(url);
        const current = data.current_weather || {};

        return {
          success: true,
          action,
          city: target.name,
          temp: current.temperature,
          windspeed: current.windspeed,
          message: `Clima atual em ${target.name}: ${current.temperature}°C, vento a ${current.windspeed} km/h.`
        };
      }

      case 'ip_info': {
        const url = 'http://ip-api.com/json/';
        const data = await fetchJson(url);

        return {
          success: true,
          action,
          ip: data.query,
          country: data.country,
          city: data.city,
          isp: data.isp,
          message: `IP Público: ${data.query} (${data.city}, ${data.country}) — Provedor: ${data.isp}.`
        };
      }

      case 'noticias_tech': {
        const topUrl = 'https://hacker-news.firebaseio.com/v0/topstories.json';
        const ids = await fetchJson(topUrl);
        const topIds = ids.slice(0, 3);
        const stories = [];

        for (const id of topIds) {
          try {
            const item = await fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
            if (item && item.title) stories.push({ title: item.title, url: item.url });
          } catch { /* ok */ }
        }

        const newsText = stories.map((s, i) => `${i + 1}. ${s.title}`).join(' | ');
        return {
          success: true,
          action,
          stories,
          message: `Principais notícias tech: ${newsText}`
        };
      }

      default:
        return { success: false, action, error: `Ação "${action}" não reconhecida.` };
    }
  } catch (error) {
    return { success: false, action, error: error.message };
  }
}

export default {
  name: 'public_apis',
  description: 'Expansão de APIs Públicas Gratuitas (Zero Custo): Obtém cotações de moedas/criptomoedas em tempo real (USD, EUR, BTC), previsão do tempo, informações do IP público e notícias de tecnologia sem consumir tokens de LLM.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação da API: "cotacao" (dólar, euro, bitcoin), "clima" (previsão do tempo), "ip_info" (geolocalização e IP público) ou "noticias_tech" (manchetes de tecnologia).',
        enum: ['cotacao', 'clima', 'ip_info', 'noticias_tech']
      },
      cidade: {
        type: 'string',
        description: 'Nome da cidade para previsão do tempo (ex: "São Paulo", "Rio de Janeiro", "Brasília"). Oportuno com a ação clima.'
      }
    },
    required: ['action']
  },

  async execute({ action, cidade }) {
    return await runPublicApis({ action, cidade });
  }
};

/**
 * Estágio 3 — Skill Fast Path (multi-comando)
 *
 * Executa comandos DIRETOS sem passar pelo LLM. Suporta COMANDOS COMPOSTOS:
 * "abre o youtube, o tiktok, pesquisa X no google e abre meus documentos"
 * → escaneia a frase, encontra TODAS as ações e executa em paralelo.
 *
 * Suporta também "em janelas separadas": junta as aberturas web numa única
 * chamada abrir_janelas_separadas (cada site numa janela Chrome desagrupada).
 *
 * Se a frase não tiver nenhuma ação direta, retorna {} e o pipeline segue para o LLM.
 */

import { executeTool } from '../tools/executor.js';
import { trackEvent } from '../learning/index.js';
import { SEARCH_VERB, isPlausibleSearch } from './searchGuard.js';
import { buildDiagnosticSummary } from '../tools/native/diagnostico_modelos.js';
import { compileSkill, approvePendingSkill, rejectPendingSkill, listPendingSkills } from '../learning/skillCompiler.js';
import { clearSessionMode, getSessionMode, listModes, setSessionMode } from '../system/operationModes.js';
import {
  getProfilePhrase, listProfiles, setProfile,
  setAlias, expandAliases,
  getRoutine, listRoutines, setRoutine,
} from './userMacros.js';

// Identificador legível da ação para estatísticas ("comandos mais usados")
function _actionId(a) {
  return a.args?.skill || a.args?.url || a.tool;
}

function _norm(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

// Detecta domínios soltos numa frase ("abre o stackoverflow.com", "studio.youtube.com")
const DOMAIN_RE = /\b((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s,;]*)?)\b/gi;
const _NOT_DOMAIN = /\.(py|js|txt|md|exe|json|png|jpg|mp4|pdf|bak)$/i; // extensões de arquivo

const OPEN_VERB   = /\b(abre|abrir|abra|inicia|iniciar|executa|executar|roda|rodar|liga|ligar|chama|chamar|poe|bota|botar|coloca|manda|joga)\b/;
const CLOSE_VERB  = /\b(fecha|fechar|feche|encerra|encerrar|mata|matar)\b/;
// SEARCH_VERB/isPlausibleSearch vêm de ./searchGuard.js (só comandos; recusa conversa e busca sem assunto)
// "em janelas separadas / diferentes / desagrupadas / cada um em uma janela"
const SEPARATE_WINDOWS = /\b(janelas?\s+(separad\w*|diferent\w*|desagrupad\w*|individua\w*|propri\w*)|desagrupad\w*|cada\s+(um|uma|site|aba|coisa)\s+(em|numa|em uma|na sua|em sua)\s+(janela|aba))\b/;

// Apps com skill Python dedicada. `url` = versão web (para "janelas separadas").
const APPS = [
  { alias: ['spotify'],                            skill: 'open_spotify',  nome: 'Spotify',  url: 'open.spotify.com' },
  { alias: ['youtube', 'you tube'],                skill: 'open_youtube',  nome: 'YouTube',  url: 'youtube.com' },
  { alias: ['claude'],                             skill: 'open_claude',   nome: 'Claude',   url: 'claude.ai' },
  { alias: ['kiro'],                               skill: 'open_kiro',     nome: 'Kiro' },
  { alias: ['vscode', 'vs code', 'visual studio'], skill: 'open_vscode',   nome: 'VS Code' },
  { alias: ['whatsapp', 'whats app', 'zap'],       skill: 'open_whatsapp', nome: 'WhatsApp', url: 'web.whatsapp.com' },
  { alias: ['github', 'git hub'],                  skill: 'open_github',   nome: 'GitHub',   url: 'github.com' },
];

// Sites abertos via browser_open (qualquer URL).
const SITES = [
  { alias: ['google drive', 'drive'],   url: 'drive.google.com',   nome: 'Google Drive' },
  { alias: ['tiktok', 'tik tok'],       url: 'tiktok.com',         nome: 'TikTok' },
  { alias: ['gmail'],                   url: 'mail.google.com',    nome: 'Gmail' },
  { alias: ['outlook'],                 url: 'outlook.live.com',   nome: 'Outlook' },
  { alias: ['discord'],                 url: 'discord.com/app',    nome: 'Discord' },
  { alias: ['telegram'],                url: 'web.telegram.org',   nome: 'Telegram' },
  { alias: ['instagram', 'insta'],      url: 'instagram.com',      nome: 'Instagram' },
  { alias: ['facebook'],                url: 'facebook.com',       nome: 'Facebook' },
  { alias: ['linkedin'],                url: 'linkedin.com',       nome: 'LinkedIn' },
  { alias: ['twitch'],                  url: 'twitch.tv',          nome: 'Twitch' },
  { alias: ['netflix'],                 url: 'netflix.com',        nome: 'Netflix' },
  { alias: ['reddit'],                  url: 'reddit.com',         nome: 'Reddit' },
  { alias: ['pinterest'],               url: 'pinterest.com',      nome: 'Pinterest' },
  { alias: ['canva'],                   url: 'canva.com',          nome: 'Canva' },
  { alias: ['notion'],                  url: 'notion.so',          nome: 'Notion' },
  { alias: ['figma'],                   url: 'figma.com',          nome: 'Figma' },
  { alias: ['trello'],                  url: 'trello.com',         nome: 'Trello' },
  { alias: ['chatgpt', 'chat gpt'],     url: 'chat.openai.com',    nome: 'ChatGPT' },
  { alias: ['gemini'],                  url: 'gemini.google.com',  nome: 'Gemini' },
  { alias: ['google maps', 'maps'],     url: 'maps.google.com',    nome: 'Google Maps' },
];

// Pastas abertas via pasta_abrir.
const FOLDERS = [
  { alias: ['documentos', 'documents', 'meus arquivos'], pasta: 'documentos', nome: 'Documentos' },
  { alias: ['downloads'],                                pasta: 'downloads',  nome: 'Downloads' },
  { alias: ['area de trabalho', 'desktop'],              pasta: 'desktop',    nome: 'Área de Trabalho' },
  { alias: ['imagens', 'fotos', 'pictures'],             pasta: 'imagens',    nome: 'Imagens' },
  { alias: ['videos', 'meus videos', 'nossos videos'],   pasta: 'videos',     nome: 'Vídeos' },
  { alias: ['musicas', 'music'],                         pasta: 'musicas',    nome: 'Músicas' },
];

function _searchUrl(skill, query) {
  const q = encodeURIComponent(query);
  return skill === 'open_youtube'
    ? `https://www.youtube.com/results?search_query=${q}`
    : `https://www.google.com/search?q=${q}`;
}

/** Extrai a ação de pesquisa (se houver). */
function extractSearch(msg) {
  const m = SEARCH_VERB.exec(msg);
  if (!m) return null;

  let rest = msg.slice(m.index + m[0].length);
  const target = /\byoutube\b/.test(rest) ? { skill: 'open_youtube', nome: 'YouTube' }
                                          : { skill: 'open_google',  nome: 'Google' };
  // Corta a query no próximo comando (abrir/fechar) OU em marcações de janela
  // ("cada um em uma janela", "em janelas separadas", etc.)
  rest = rest.split(/\s*,?\s*(?:e\s+)?(?:abr[ae]|abrir|abra|fecha|fechar|poe|bota|coloca|manda|cada\s+(?:um|uma)|em\s+janelas?|em\s+(?:uma|sua)\s+(?:janela|aba)|janelas?\s+(?:separ|difer|desagr))\b/)[0];
  const query = rest
    .replace(/\b(no|na|pelo|pela|um[a]?)\s+(google|youtube|internet|web|navegador|pesquisa)\b/g, ' ')
    .replace(/^\s*(no|na|sobre|por|de|acerca de|que fala sobre|a respeito de)\b/g, ' ')
    .replace(/\b(sobre|acerca de|a respeito de)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '')
    .trim();

  if (!isPlausibleSearch({ msg, verb: m[0], query })) return null; // na dúvida, deixa o LLM entender/perguntar
  return {
    querySpanStart: m.index,
    action: {
      tool: 'python_skill',
      args: { skill: target.skill, args: { query } },
      label: `pesquisa por "${query}" no ${target.nome}`,
      webUrl: _searchUrl(target.skill, query),
    },
  };
}

/** Analisa a mensagem e retorna a lista de ações diretas (pode ser várias). */
function matchActions(rawMsg) {
  const msg = _norm(rawMsg);
  const actions = [];

  // ── Comandos "solo" ────────────────────────────────────────────────────────
  // Volume/áudio — exige contexto de áudio (evita falso-positivo em "mudou", "mutação").
  const audioCtx  = /\b(volume|som|audio|microfone|alto[- ]?falante)\b/.test(msg);
  const muteWord   = /\b(muta\b|mutar\b|mute\b|silencia\w*|silenciar|emudece\w*)\b/.test(msg) || /\b(sem som|no mudo|tira o som|deixa mudo|deixa no mudo)\b/.test(msg);
  const unmuteWord = /\b(desmuta\w*|tira o mudo|reativa o som|volta o som|liga o som)\b/.test(msg);
  if (audioCtx || muteWord || unmuteWord) {
    if (audioCtx && /\b(aument\w*|sobe\w*|subir|mais alto|maximo|max)\b/.test(msg))        return [{ tool: 'python_skill', args: { skill: 'volume_controle', args: { acao: 'aumentar' } }, label: 'Volume aumentado' }];
    if (audioCtx && /\b(diminu\w*|abaix\w*|reduz\w*|baix\w*|mais baixo|menos)\b/.test(msg)) return [{ tool: 'python_skill', args: { skill: 'volume_controle', args: { acao: 'diminuir' } }, label: 'Volume reduzido' }];
    if (unmuteWord)                                                                       return [{ tool: 'python_skill', args: { skill: 'volume_controle', args: { acao: 'unmute' } }, label: 'Som reativado' }];
    if (muteWord)                                                                         return [{ tool: 'python_skill', args: { skill: 'volume_controle', args: { acao: 'mute' } }, label: 'Som no mudo' }];
  }
  if (/\b(screenshot|print|captura|capturar)\w*/.test(msg) && /\b(tela|print|screenshot)\b/.test(msg)) {
    return [{ tool: 'python_skill', args: { skill: 'screenshot' }, label: 'Tela capturada' }];
  }
  if (CLOSE_VERB.test(msg) && !OPEN_VERB.test(msg)) {
    const app = APPS.find(a => a.alias.some(x => msg.includes(x)));
    if (app) return [{ tool: 'python_skill', args: { skill: 'janela_fechar_todas', args: { programa: app.nome.toLowerCase() } }, label: `${app.nome} fechado` }];
    if (/\b(janela|aba|isso|essa|esta|tela|tudo)\b/.test(msg))
      return [{ tool: 'python_skill', args: { skill: 'computer_control', args: { acao: 'atalho', teclas: 'alt+f4' } }, label: 'Janela fechada' }];
  }

  // ── Comandos compostos: aberturas (apps/sites/pastas) + pesquisa ───────────
  const search = extractSearch(msg);
  const scanMsg = search
    ? msg.slice(0, search.querySpanStart) + ' ' + msg.slice(search.querySpanStart).replace(SEARCH_VERB, ' ').replace(/^[^,]*/, ' ')
    : msg;

  if (OPEN_VERB.test(msg)) {
    let openScan = ' ' + scanMsg + ' ';
    const strip = (aliases) => { for (const a of aliases) openScan = openScan.split(a).join(' '); };

    // Domínios soltos PRIMEIRO ("abre o stackoverflow.com", "studio.youtube.com") —
    // antes de escanear apps/sites, senão "youtube" dentro do domínio seria consumido.
    const domains = [...new Set((openScan.match(DOMAIN_RE) || []).map(d => d.toLowerCase()).filter(d => !_NOT_DOMAIN.test(d)))];
    for (const d of domains) {
      actions.push({ tool: 'browser_open', args: { url: d }, label: d, webUrl: d });
      openScan = openScan.split(d).join(' ');
    }

    // Sites (mais específicos: "google drive" antes de "google")
    for (const s of SITES) {
      if (s.alias.some(a => openScan.includes(a))) {
        actions.push({ tool: 'browser_open', args: { url: s.url }, label: s.nome, webUrl: s.url });
        strip(s.alias);
      }
    }
    // Apps
    for (const app of APPS) {
      if (app.alias.some(a => openScan.includes(a))) {
        actions.push({ tool: 'python_skill', args: { skill: app.skill }, label: app.nome, webUrl: app.url });
        strip(app.alias);
      }
    }
    // Pastas (não têm versão web — sempre abrem no Explorer)
    for (const f of FOLDERS) {
      if (f.alias.some(a => openScan.includes(a))) {
        actions.push({ tool: 'python_skill', args: { skill: 'pasta_abrir', args: { pasta: f.pasta } }, label: `pasta ${f.nome}` });
        strip(f.alias);
      }
    }
    // "abre o google" puro
    const searchIsGoogle = search && search.action.args.skill === 'open_google';
    if (/\bgoogle\b/.test(openScan) && !searchIsGoogle)
      actions.push({ tool: 'python_skill', args: { skill: 'open_google' }, label: 'Google', webUrl: 'google.com' });
  }

  if (search) actions.push(search.action);

  // Dedup
  const seen = new Set();
  let unique = actions.filter(a => {
    const sub = a.args.args ? JSON.stringify(a.args.args) : '';
    const key = `${a.tool}:${a.args.skill || a.args.url || ''}:${sub}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });

  // ── Janelas separadas: junta as aberturas web numa só chamada desagrupada ──
  if (SEPARATE_WINDOWS.test(msg)) {
    const webActs = unique.filter(a => a.webUrl);
    if (webActs.length >= 2) {
      const urls   = webActs.map(a => a.webUrl);
      const others = unique.filter(a => !a.webUrl);
      unique = [
        { tool: 'python_skill', args: { skill: 'abrir_janelas_separadas', args: { urls } },
          label: `${urls.length} sites em janelas separadas` },
        ...others,
      ];
    }
  }

  return unique;
}

function _buildResponse(results, voice) {
  const senhor = voice === 'jarvis' ? ', senhor' : '';
  const okLabels   = results.filter(r => r.ok).map(r => r.label);
  const failLabels = results.filter(r => !r.ok).map(r => r.label);

  let msg = '';
  if (okLabels.length === 1)    msg = `Pronto${senhor}. ${okLabels[0]}.`;
  else if (okLabels.length > 1) msg = `Pronto${senhor}. Executei: ${okLabels.join(', ')}.`;
  if (failLabels.length > 0)    msg += (msg ? ' ' : '') + `Não consegui: ${failLabels.join(', ')}.`;
  return msg || `Não consegui executar isso agora${senhor}.`;
}

async function _runActions(actions, ctx) {
  console.log(`  [skillFastPath] ⚡ ${actions.length} ação(ões) direta(s) sem LLM: ${actions.map(a => a.label).join(', ')}`);
  if (typeof ctx.onUpdate === 'function') {
    ctx.onUpdate({ message: actions.length > 1 ? `Executando ${actions.length} ações…` : `${actions[0].label}…` });
  }

  const results = await Promise.all(actions.map(async (a) => {
    try {
      const r = await executeTool(a.tool, a.args, ctx.tools);
      const ok = r && !r.error;
      if (ok) trackEvent('tool_used', { tool: _actionId(a) }); // estatística de comandos
      return { label: a.label, ok, tool: a.tool, args: a.args, result: r };
    } catch (e) {
      return { label: a.label, ok: false, tool: a.tool, args: a.args, result: { error: e.message } };
    }
  }));

  const response = _buildResponse(results, ctx.voice);
  return {
    stop: true,
    response,
    context: {
      response,
      toolsUsed:   results.map(r => ({ name: r.tool, args: r.args })),
      toolResults: results.map((r, i) => ({ toolCallId: `fast_${i}`, result: r.result })),
    },
  };
}

function _reply(text) { return { stop: true, response: text, context: { response: text } }; }

// ── Confirmação de ações destrutivas (estado por sessão) ─────────────────────
const _pendingConfirm = new Map(); // sessionId → { actions, ts }
const CONFIRM_TTL = 120000;
const _AFFIRM = /\b(sim|pode|confirma\w*|isso|manda|vai|claro|com certeza|aham|positivo|ok|beleza|fechou|exato|quero)\b/;
const _NEGATE = /\b(nao|cancela\w*|deixa|para|esquece|negativo|melhor nao)\b/;
const _DESTRUCTIVE = /\b(fecha|fechar|feche|encerra|encerrar|mata|matar)\b.*\b(tudo|todas|todos|geral|os programas|as janelas|as abas)\b/;

// ── Ensino de alias: "quando eu disser X faça/abre Y" ────────────────────────
function _matchTeachAlias(raw) {
  const m = raw.match(/quando eu (?:disser|falar|fala|dizer|digo)\s+["']?(.+?)["']?[,]?\s+(?:voce\s+|vc\s+)?((?:abr|fech|pesquis|busc|aument|diminu|mut|tir|capt|liga|roda|executa|inicia|joga|manda|toca|poe|bota|coloca)\w*\b.*)/i);
  if (!m) return null;
  const trigger = m[1].trim();
  const target  = m[2].trim();
  if (trigger.length < 2 || target.length < 3) return null;
  return { trigger, target };
}

// ── Criar perfil: "cria o modo/perfil X com Y" ───────────────────────────────
function _matchCreateProfile(raw) {
  const m = raw.match(/(?:cria|criar|salva|salvar|guarda|guardar|define|definir|configura)\s+(?:o\s+|um\s+)?(?:perfil|modo)\s+["']?([\wçáéíóúâêôãõ]+)["']?\s+(?:com|como|que abre|abrindo|para abrir|=|:)\s+(.+)/i);
  if (!m) return null;
  const name = m[1].trim();
  let phrase = m[2].trim();
  // Garante que a frase tem verbo de abertura para o matchActions reconhecer
  if (!OPEN_VERB.test(_norm(phrase))) phrase = `abre ${phrase}`;
  return { name, phrase };
}

// ── Criar rotina: "cria a rotina/modo X com Y" ─────────────────────────────
function _matchCreateRoutine(raw) {
  const m = raw.match(/(?:cria|criar|salva|salvar|guarda|guardar|define|definir|configura)\s+(?:a\s+|uma\s+|o\s+|um\s+)?(?:rotina|macro|automacao|automação)\s+["']?([\wçáéíóúâêôãõ\s-]+?)["']?\s+(?:com|como|que abre|abrindo|para abrir|=|:)\s+(.+)/i);
  if (!m) return null;
  const name = m[1].trim();
  let phrase = m[2].trim();
  if (!OPEN_VERB.test(_norm(phrase))) phrase = `abre ${phrase}`;
  return { name, phrase };
}

// Atalho direto para gerenciar e executar o Modo de Trabalho nativo
function _matchModoTrabalhoCommand(normMsg) {
  // Ignora se for uma pergunta conceitual (mas permite perguntas de listagem)
  if (/[?]/.test(normMsg) && !/\b(quais|quais\s+sites|listar|lista|mostrar|mostra)\b/.test(normMsg)) {
    return null;
  }
  if (/\b(como|voce|pode|consegue|sabe|por que)\b/.test(normMsg) && !/\b(quais|listar|lista|mostrar|mostra)\b/.test(normMsg)) {
    return null;
  }

  if (!/\b(modo\s+de\s+trabalho|modo\s+trabalho|modo_trabalho)\b/.test(normMsg)) {
    return null;
  }

  const cleanItem = (item) => (item || '')
    .replace(/^(?:o|a|os|as|um|uma)\s+/, '')
    .replace(/^(?:site|sites|programa|programas|app|apps|aplicativo|aplicativos)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const isAdd = /\b(adicion\w*|inclu\w*|acrescent\w*|poe|bota|coloca|met[ei]|salva\w*|guarda\w*)\b/.test(normMsg);
  const isRem = /\b(tira\w*|remov\w*|retir\w*|exclu\w*|deleta\w*|apaga\w*)\b/.test(normMsg);
  const isList = /\b(list\w*|mostr\w*|ver\b|quais|exibi\w*)\b/.test(normMsg);

  if (isAdd) {
    const mAdd = normMsg.match(/\b(?:adicion\w*|inclu\w*|acrescent\w*|poe|bota|coloca|met[ei]|salva\w*|guarda\w*)\s+(?:o\s+|a\s+)?(.+?)(?:\s+(?:no|na|para|pro|pra|ao)\s+(?:modo|modo\s+de\s+trabalho|modo\s+trabalho)|\s*$)/i);
    const item = cleanItem(mAdd ? mAdd[1] : '');
    if (item) return { acao: 'adicionar', item };
  }

  if (isRem) {
    const mRem = normMsg.match(/\b(?:tira\w*|remov\w*|retir\w*|exclu\w*|deleta\w*|apaga\w*)\s+(?:o\s+|a\s+)?(.+?)(?:\s+(?:do|da|do\s+modo|da)\s+(?:modo|modo\s+de\s+trabalho|modo\s+trabalho)|\s*$)/i);
    const item = cleanItem(mRem ? mRem[1] : '');
    if (item) return { acao: 'remover', item };
  }

  if (isList) {
    return { acao: 'listar' };
  }

  // Se for apenas "modo de trabalho" ou "ativar modo de trabalho", executa
  const isExec = /\b(ativ\w*|inici\w*|execut\w*|rodar?|liga\w*|entra\w*|comeca\w*|bora|vamos)\b/.test(normMsg) ||
                 normMsg.replace(/\b(o|a|os|as|do|da)\b/g, '').trim() === 'modo de trabalho' ||
                 normMsg.trim() === 'modo trabalho';
  if (isExec) {
    return { acao: 'ativar' };
  }

  return null;
}

// ── Ativar perfil: "modo X" / "ativa o modo X" / "entra no modo X" ───────────
// ── Edição de perfil por voz ("adiciona o gmail no modo trabalho") ───────────
// Extrai os itens (apps/sites/domínios) citados na mensagem.
function _scanProfileItems(text) {
  const scan = ' ' + text + ' ';
  const found = [];
  for (const s of SITES)   if (s.alias.some(a => scan.includes(a)))   found.push(s.alias[0]);
  for (const app of APPS)  if (app.alias.some(a => scan.includes(a))) found.push(app.alias[0]);
  for (const f of FOLDERS) if (f.alias.some(a => scan.includes(a)))   found.push(f.alias[0]);
  for (const d of (scan.match(DOMAIN_RE) || [])) {
    const dl = d.toLowerCase();
    if (!_NOT_DOMAIN.test(dl)) found.push(dl);
  }
  return [...new Set(found)];
}
// Lê os apps de uma frase de perfil ("abre A, B e C em janelas separadas" → [A,B,C])
function _phraseToItems(phrase) {
  return _norm(phrase)
    .replace(/^.*?\babre\b\s*/, '')
    .replace(/\bem janelas?.*$/, '')
    .replace(/\bcada (um|uma).*$/, '')
    .trim()
    .split(/\s*,\s*|\s+e\s+/)
    .map(s => s.replace(/^(o|a|os|as|do|da)\s+/, '').trim())
    .filter(Boolean);
}
function _itemsToPhrase(items) {
  const list = items.length > 1
    ? items.slice(0, -1).join(', ') + ' e ' + items[items.length - 1]
    : (items[0] || '');
  return `abre ${list} em janelas separadas`;
}

// Detecta pergunta/condicional — nesses casos não executamos comando, vai pro chat.
function _isQuestion(normMsg) {
  return /[?]/.test(normMsg) ||
    /\b(se eu|sera que|consegue|voce (consegue|pode|sabe|conseguiria|poderia)|poderia|da pra|seria possivel|como (faco|fazer|eu|posso)|o que|sera)\b/.test(normMsg);
}

function _matchEditProfile(normMsg) {
  if (_isQuestion(normMsg)) return null;
  const isAdd = /\b(adicion\w*|inclu\w*|acrescent\w*|poe|bota|coloca|met[ei])\b/.test(normMsg);
  const isRem = /\b(tira\w*|remov\w*|retir\w*|exclu\w*|deleta\w*|apaga\w*)\b/.test(normMsg);
  if ((!isAdd && !isRem) || !/\b(modo|perfil)\b/.test(normMsg)) return null;

  // Perfil alvo (por nome conhecido)
  let target = null;
  for (const name of listProfiles()) {
    const stem = name.replace(/[aeiou]+$/i, '') || name;
    if (stem.length >= 3 && new RegExp(`\\b${stem}\\w*`).test(normMsg)) { target = name; break; }
  }
  if (!target) return null;

  const items = _scanProfileItems(normMsg).filter(i => i !== target);
  return { target, action: isRem ? 'remove' : 'add', items };
}

// Reconhece ativação de perfil de forma robusta:
//  - "samuel trabalhar" / "trabalho" (nome do perfil, mesmo conjugado)
//  - "modo trabalho" / "modo de trabalho" / "ativa o perfil estudo"
// Casa pelo NOME REAL dos perfis existentes (não pela palavra depois de "modo").
function _matchActivateProfile(normMsg) {
  if (_isQuestion(normMsg)) return null; // pergunta/condicional → não ativa

  const profiles = listProfiles(); // ex.: ['trabalho','estudo','lazer']
  const hasCue   = /\b(modo|perfil|ativa\w*|entra\w*|inicia\w*|liga\w*|coloca\w*|comeca\w*|bora|vamos)\b/.test(normMsg);
  const words    = normMsg.split(/\s+/).filter(Boolean).length;

  // 1) Algum perfil CONHECIDO aparece (com raiz, p/ pegar "trabalhar", "estudar"...)
  for (const name of profiles) {
    const stem = name.replace(/[aeiou]+$/i, '') || name; // trabalho→trabalh, lazer→lazer
    if (stem.length >= 3 && new RegExp(`\\b${stem}\\w*`).test(normMsg)) {
      // Ativa se houver pista (modo/perfil/ativa...) OU se a frase for curta (comando direto)
      if (hasCue || words <= 4) return { name, explicit: true };
    }
  }

  // 2) "modo/perfil X" com nome desconhecido (pula "de/do/da") → para avisar
  const m = /\b(?:modo|perfil)\s+(?:de\s+|do\s+|da\s+)?([a-zç]{3,})/.exec(normMsg);
  if (m) return { name: m[1], explicit: true };

  return null;
}

function _matchActivateRoutine(normMsg) {
  if (_isQuestion(normMsg)) return null;
  const routines = listRoutines();
  const hasCue = /\b(modo|rotina|macro|automacao|automação|ativa\w*|entra\w*|inicia\w*|executa\w*|roda\w*|liga\w*|comeca\w*|bora|vamos)\b/.test(normMsg);
  const words = normMsg.split(/\s+/).filter(Boolean).length;

  for (const name of routines) {
    const parts = name.split(/\s+/).filter(Boolean);
    const exact = normMsg.includes(name);
    const allParts = parts.length > 1 && parts.every(p => normMsg.includes(p));
    if ((exact || allParts) && (hasCue || words <= parts.length + 2)) {
      return { name };
    }
  }

  return null;
}

function _matchOperationMode(normMsg) {
  if (/\b(qual|mostrar|mostra|status|modo atual|modo ativo)\b/.test(normMsg) && /\bmodo\b/.test(normMsg)) {
    return { acao: 'status' };
  }
  if (/\b(sair|sai|voltar|volta|desativar|desativa)\b.*\bmodo\b/.test(normMsg)) {
    return { acao: 'sair' };
  }

  const explicit = /\b(modo\s+(?:operacao|operação|os|cognitivo)|entrar\s+no\s+modo|entra\s+no\s+modo|ativar\s+modo\s+(?:operacao|operação)?|ativa\s+modo\s+(?:operacao|operação)?|seta\s+modo|troca\s+para\s+modo)\b/.test(normMsg);
  if (!explicit) return null;

  for (const mode of listModes()) {
    const id = mode.id.replace('_', ' ');
    const label = _norm(mode.label);
    if (normMsg.includes(id) || normMsg.includes(mode.id) || normMsg.includes(label)) {
      return { acao: 'ativar', modo: mode.id };
    }
  }

  return { acao: 'listar' };
}

function _matchSecurityAuditCommand(normMsg) {
  if (_isQuestion(normMsg)) return null;

  if (/\b(auditar|audit|scan|verificar|checar|analisar|analise)\b.*\b(segurança|seguranca|segredo|segredos|chave|chaves|vazamento|sast|vulnerabilidade|vulnerabilidades|env)\b/.test(normMsg) ||
      /\b(security\s*scan|security\s*audit|sast\s*scan|gitleaks|scan\s*de\s*seguranca|scan\s*de\s*segurança)\b/.test(normMsg)) {
    
    if (/\b(segredo|segredos|chave|chaves|vazamento|token|tokens)\b/.test(normMsg)) {
      return { action: 'scan_secrets' };
    }
    if (/\b(sast|codigo|código|vulnerabilidade|vulnerabilidades|brecha|brechas)\b/.test(normMsg)) {
      return { action: 'sast_audit' };
    }
    if (/\b(env|ambiente|configuração|configuracao)\b/.test(normMsg)) {
      return { action: 'env_check' };
    }
    return { action: 'full_audit' };
  }
  return null;
}

function _matchWorkspaceBridgeCommand(normMsg) {
  if (_isQuestion(normMsg)) return null;

  if (/\b(git\s*status|status\s+do\s+git|como\s+ta\s+o\s+git|comits?\s+pendentes?)\b/.test(normMsg)) {
    return { action: 'git_status' };
  }
  if (/\b(git\s*diff|diferencas\s+do\s+git|diferenças\s+do\s+git|ver\s+diff|mostrar\s+diff)\b/.test(normMsg)) {
    return { action: 'git_diff' };
  }
  if (/\b(comitar|fazer\s+commit|git\s+commit|salvar\s+no\s+git)\b/.test(normMsg)) {
    return { action: 'git_commit' };
  }
  if (/\b(abrir\s+no\s+vscode|abrir\s+projeto\s+no\s+vscode|abrir\s+vscode|vscode\s+abrir)\b/.test(normMsg)) {
    return { action: 'ide_open' };
  }
  if (/\b(resumo\s+do\s+projeto|info\s+do\s+workspace|informacoes\s+do\s+projeto|informações\s+do\s+projeto)\b/.test(normMsg)) {
    return { action: 'workspace_info' };
  }
  return null;
}

function _matchPublicApisV2Command(normMsg) {
  if (/\b(proximo\s+feriado|próximo\s+feriado|quando\s+e\s+o\s+proximo\s+feriado|feriados(\s+deste\s+ano|\s+do\s+ano|\s+nacionais)?|calendario\s+de\s+feriados|que\s+dias?\s+sao\s+feriado)\b/.test(normMsg)) {
    const mAno = normMsg.match(/\b(20\d{2})\b/);
    return { action: 'feriados_nacionais', ano: mAno ? Number(mAno[1]) : undefined };
  }
  const mCep = normMsg.match(/\bcep\b[^0-9]*(\d{5}[\s-]?\d{3})/);
  if (/\b(cep|endereco\s+do\s+cep|codigo\s+postal)\b/.test(normMsg) && mCep) {
    return { action: 'consulta_cep', cep: mCep[1] };
  }
  if (/\b(o\s+que\s+significa|significado\s+(da|de)|define?\s+a\s+palavra|o\s+que\s+quer\s+dizer)\b/.test(normMsg)) {
    let pal = normMsg.replace(/.*\b(palavra|significa|significado|dizer|define?)\b\s*(a\s+palavra\s+|da\s+palavra\s+|de\s+|da\s+|do\s+)?/i, '').replace(/[^a-zà-ÿçñ\s-]/gi, '').trim().split(/\s+/)[0];
    if (pal && pal.length >= 2) return { action: 'dicionario_significado', palavra: pal };
  }
  if (/\b(resumo\s+(da\s+)?wikipedia|wikipedia\s+(de|sobre)|verbete\s+(de|sobre))\b/.test(normMsg)) {
    let t = normMsg.replace(/.*\b(resumo(\s+da)?\s+wikipedia(\s+de|\s+sobre)?|wikipedia(\s+de|\s+sobre)|verbete(\s+de|\s+sobre))\b/i, '').trim();
    if (t.length >= 2) return { action: 'wikipedia_resumo', termo: t.slice(0, 80) };
  }
  if (/\btabela\s+fipe\b|\bvalor\s+do\s+(carro|veiculo|moto|caminhao)\b|\bpreco\s+fipe\b|\bfipe\s+de\b/.test(normMsg)) {
    const mCod = normMsg.match(/\b(\d{6,7}-\d)\b/);
    if (mCod) return { action: 'tabela_fipe', codigoFipe: mCod[1] };
    const mMarca = normMsg.match(/\b(?:marca|carro|veiculo|moto|caminhao)\s+([a-z][a-z\s]{2,20})/);
    if (mMarca) return { action: 'tabela_fipe', marca: mMarca[1].trim() };
    return { action: 'tabela_fipe', marca: 'honda' };
  }
  return null;
}

export function matchPublicApisV2(normMsgRaw) {
  const n = String(normMsgRaw || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return _matchPublicApisV2Command(n);
}

function _matchPublicApisCommand(normMsg) {
  if (/\b(dolar|dólar|euro|bitcoin|btc|cotacao|cotação|cambio|câmbio|quanto\s+ta\s+o\s+dolar)\b/.test(normMsg)) {
    return { action: 'cotacao' };
  }
  if (/\b(clima|tempo|temperatura|previsao\s+do\s+tempo|previsão\s+do\s+tempo)\b/.test(normMsg)) {
    let cidade = 'Sao Paulo';
    const mCity = normMsg.match(/(?:em|de|para)\s+([a-z\s]+)$/i);
    if (mCity) cidade = mCity[1].trim();
    return { action: 'clima', cidade };
  }
  if (/\b(meu\s+ip|ip\s+publico|ip\s+público|qual\s+meu\s+ip)\b/.test(normMsg)) {
    return { action: 'ip_info' };
  }
  if (/\b(noticias\s+tech|notícias\s+tech|noticias\s+de\s+tecnologia|notícias\s+de\s+tecnologia)\b/.test(normMsg)) {
    return { action: 'noticias_tech' };
  }
  return null;
}

function _matchHexStrikeCommand(normMsg) {
  // Só status é fast-path (0 tokens, sem risco); scans exigem alvo explícito → LLM + approval gate
  if (/\b(status|saude|saúde|health|ok\?)\b[^]{0,20}\b(hexstrike|hex\s+strike)\b/.test(normMsg) ||
      /\b(hexstrike|hex\s+strike)\b[^]{0,20}\b(status|saude|saúde|health|online|rodando)\b/.test(normMsg)) {
    return { action: 'health' };
  }
  return null;
}

function _matchMediaGenerativaCommand(normMsg) {
  if (/\b(status\s+do\s+estudio|status\s+do\s+estúdio|motores\s+de\s+midia|motores\s+de\s+mídia)\b/.test(normMsg)) {
    return { action: 'status_estudio' };
  }
  if (/\b(arte|imagem|desenho|foto)\b.*\b(estilo|no\s+estilo)\b\s*(cyberpunk|anime|realista|render3d|pixelart|aquarela)\b/.test(normMsg)) {
    const mStyle = normMsg.match(/\b(cyberpunk|anime|realista|render3d|pixelart|aquarela)\b/);
    const estilo = mStyle ? mStyle[1] : 'cyberpunk';
    let descricao = normMsg.replace(/^(cria|gere|faça|faca|desenhe|monte)\s+uma?\s+(arte|imagem|foto|desenho)\s+(no\s+estilo|estilo)?\s*\w*\s*/i, '').trim();
    if (descricao.length < 3) descricao = 'cidade futurista';
    return { action: 'gerar_arte_estilo', estilo, descricao };
  }
  return null;
}

function _matchSelfHealingCommand(normMsg) {
  if (_isQuestion(normMsg)) return null;
  if (/\b(reparar\s+sistema|reparar\s+ferramentas|autocura|auto-cura|corrigir\s+erros|limpar\s+travas|reparar\s+skills)\b/.test(normMsg)) {
    return { action: 'reparar_sistema' };
  }
  if (/\b(saude\s+do\s+sistema|saúde\s+do\s+sistema|status\s+de\s+saude|status\s+de\s+saúde|integridade\s+do\s+sistema|score\s+de\s+saude)\b/.test(normMsg)) {
    return { action: 'status_saude' };
  }
  if (/\b(diagnostico\s+geral|diagnóstico\s+geral|auto\s*diagnostico|auto-diagnostico|auto\s*diagnóstico|auto-diagnóstico|auditar\s+saude|verificar\s+saude)\b/.test(normMsg)) {
    return { action: 'diagnostico_geral' };
  }
  return null;
}

function _matchChimeraCommand(normMsg) {
  if (_isQuestion(normMsg)) return null;
  if (/\b(mitre|red\s*team|blue\s*team|simular\s+ataque|simula[cç][aã]o\s+de\s+ataque|amea[cç]a\s+interna|insider\s+threat|ataque\s+mitre)\b/.test(normMsg)) {
    return { action: 'simulacao_mitre' };
  }
  if (/\b(briefing\s+matinal|briefing\s+do\s+dia|pauta\s+do\s+dia|agenda\s+de\s+hoje|planejamento\s+diario|planejamento\s+di[aá]rio)\b/.test(normMsg)) {
    return { action: 'briefing_matinal' };
  }
  if (/\b(reuni[aã]o\s+dos\s+agentes|mesa\s+redonda|reuni[aã]o\s+estrat[eé]gica|debate\s+dos\s+agentes|planejar\s+com\s+agentes|sociedade\s+de\s+agentes|chimera\s+planner)\b/.test(normMsg)) {
    let pauta = normMsg.replace(/^(reuni[aã]o\s+dos\s+agentes|mesa\s+redonda|reuni[aã]o\s+estrat[eé]gica|debate\s+dos\s+agentes|planejar\s+com\s+agentes)\s*(?:sobre|para|de)?\s*/i, '').trim();
    return { action: 'reuniao_estrategica', pauta };
  }
  return null;
}

export async function skillFastPath(ctx) {
  const sid     = ctx.sessionId || 'default';
  // Versão autocontida do queryRewrite — "fecha ele" já chega como "fecha o spotify"
  const rawMsg  = ctx.effectiveMessage || ctx.userMessage;
  const normMsg = _norm(rawMsg);

  // 0.8. DevSecOps & Security Audit (Estágio 11)
  const secCmd = _matchSecurityAuditCommand(normMsg);
  if (secCmd) {
    console.log(`  [skillFastPath] ⚡ Auditoria DevSecOps: action=${secCmd.action}`);
    return await _runActions([{
      tool: 'security_audit',
      args: { action: secCmd.action },
      label: `Auditoria de segurança (${secCmd.action})`
    }], ctx);
  }

  // 0.9. IDE & Workspace Bridge (Estágio 12)
  const wsCmd = _matchWorkspaceBridgeCommand(normMsg);
  if (wsCmd) {
    console.log(`  [skillFastPath] ⚡ Workspace Bridge: action=${wsCmd.action}`);
    return await _runActions([{
      tool: 'workspace_bridge',
      args: { action: wsCmd.action },
      label: `Automação IDE/Git (${wsCmd.action})`
    }], ctx);
  }

  // 0.10. Public APIs Zero Custo (Pilar 6)
  const apiV2Cmd = _matchPublicApisV2Command(normMsg);
  if (apiV2Cmd) {
    console.log(`  [skillFastPath] ⚡ Public APIs v2: action=${apiV2Cmd.action}`);
    return await _runActions([{
      tool: 'public_apis_v2',
      args: apiV2Cmd,
      label: `Consulta API v2 (${apiV2Cmd.action})`
    }], ctx);
  }

  const apiCmd = _matchPublicApisCommand(normMsg);
  if (apiCmd) {
    console.log(`  [skillFastPath] ⚡ Public APIs: action=${apiCmd.action}`);
    return await _runActions([{
      tool: 'public_apis',
      args: { action: apiCmd.action, cidade: apiCmd.cidade },
      label: `Consulta API (${apiCmd.action})`
    }], ctx);
  }

  // 0.10.5. HexStrike AI (bridge de segurança local)
  const hexCmd = _matchHexStrikeCommand(normMsg);
  if (hexCmd) {
    console.log(`  [skillFastPath] ⚡ HexStrike: action=${hexCmd.action}`);
    return await _runActions([{
      tool: 'hexstrike',
      args: { action: hexCmd.action },
      label: `HexStrike (${hexCmd.action})`
    }], ctx);
  }

  // 0.11. Mídia Generativa & Estúdio (Pilar 5)
  const mediaCmd = _matchMediaGenerativaCommand(normMsg);
  if (mediaCmd) {
    console.log(`  [skillFastPath] ⚡ Mídia Generativa: action=${mediaCmd.action}`);
    return await _runActions([{
      tool: 'media_generativa',
      args: { action: mediaCmd.action, estilo: mediaCmd.estilo, descricao: mediaCmd.descricao },
      label: `Estúdio Mídia (${mediaCmd.action})`
    }], ctx);
  }

  // 0.12. Self-Correction & Self-Healing Loop (Estágio 16)
  const healCmd = _matchSelfHealingCommand(normMsg);
  if (healCmd) {
    console.log(`  [skillFastPath] ⚡ Self-Healing Loop: action=${healCmd.action}`);
    return await _runActions([{
      tool: 'auto_diagnostico_healing',
      args: { action: healCmd.action },
      label: `Auto-cura e Diagnóstico (${healCmd.action})`
    }], ctx);
  }

  // 0.13. Chimera Multi-Agent Society & MITRE ATT&CK Simulation (Estágio 17)
  const chimeraCmd = _matchChimeraCommand(normMsg);
  if (chimeraCmd) {
    console.log(`  [skillFastPath] ⚡ Chimera Engine: action=${chimeraCmd.action}`);
    return await _runActions([{
      tool: 'chimera_engine',
      args: { action: chimeraCmd.action, pauta: chimeraCmd.pauta },
      label: `Chimera (${chimeraCmd.action})`
    }], ctx);
  }

  // 0. Há confirmação pendente desta sessão?
  const pending = _pendingConfirm.get(sid);
  if (pending) {
    _pendingConfirm.delete(sid);
    if (Date.now() - pending.ts < CONFIRM_TTL && _AFFIRM.test(normMsg)) {
      return await _runActions(pending.actions, ctx);
    }
    if (_NEGATE.test(normMsg)) return _reply('Ok, cancelado.');
    // Não foi sim/não claro → ignora a pendência e trata como novo comando (segue abaixo)
  }

  // 0.5. Auto-diagnóstico de modelos (responde direto, sem LLM)
  if (/\b(diagn[oó]stico|desempenho|qual.*(modelo|llm|ia).*(r[aá]pid|melhor|lent)|como.*(est[ãa]o|anda|t[aá]).*(tempo|modelo|velocidade|desempenho|lat[êe]ncia)|tempos de resposta|qual.*mais r[aá]pid)/i.test(normMsg)) {
    console.log('  [skillFastPath] ⚡ diagnóstico de modelos (sem LLM)');
    return _reply(buildDiagnosticSummary());
  }

  // 0.6. Modos de operação do Samuel OS
  const opMode = _matchOperationMode(normMsg);
  if (opMode) {
    if (opMode.acao === 'status') {
      const active = getSessionMode(sid);
      return _reply(`Modo ativo: ${active.label}. ${active.description}`);
    }
    if (opMode.acao === 'sair') {
      const active = clearSessionMode(sid);
      return _reply(`Voltei para o ${active.label}.`);
    }
    if (opMode.acao === 'ativar') {
      const active = setSessionMode(sid, opMode.modo);
      return active
        ? _reply(`Modo ${active.label} ativado. ${active.description}`)
        : _reply(`Não encontrei esse modo. Modos disponíveis: ${listModes().map(m => m.id).join(', ')}.`);
    }
    return _reply(`Modos disponíveis: ${listModes().map(m => m.id).join(', ')}.`);
  }

  // 0.7. Auto-skill (gerar/aprovar/rejeitar/listar) — o loop Reflection → Skill
  if (!_isQuestion(normMsg)) {
    // Aprovar/ativar uma skill pendente
    let m = normMsg.match(/\b(aprova\w*|ativa\w*|aceita\w*|pode (criar|salvar|ativar))\b.*\bskill\b\s*(?:chamada\s+|do\s+|da\s+)?["']?([a-z0-9_]+)?/);
    if (m && /\bskill\b/.test(normMsg) && /\b(aprova|ativa|aceita|pode)\w*/.test(normMsg)) {
      const pend = listPendingSkills();
      const target = m[3] ? pend.find(p => p.name.includes(m[3])) : (pend.length === 1 ? pend[0] : null);
      if (!pend.length) return _reply('Não há skills pendentes pra aprovar.');
      if (!target) return _reply(`Qual delas? Pendentes: ${pend.map(p => p.name).join(', ')}.`);
      const r = approvePendingSkill(target.name);
      return _reply(r.ok ? `${r.message} Já posso usá-la.` : `Não consegui: ${r.error}`);
    }
    // Rejeitar/descartar
    m = normMsg.match(/\b(rejeita\w*|descarta\w*|recusa\w*|nao (quero|cria|salva)|apaga\w*)\b.*\bskill\b\s*["']?([a-z0-9_]+)?/);
    if (m && /\bskill\b/.test(normMsg)) {
      const pend = listPendingSkills();
      const target = m[2] ? pend.find(p => p.name.includes(m[2])) : (pend.length === 1 ? pend[0] : null);
      if (target) { rejectPendingSkill(target.name); return _reply(`Descartei a skill "${target.name}".`); }
    }
    // Listar pendentes
    if (/\bskills?\s+pendentes?\b|\bque skills? (voce )?(gerou|criou|sugeriu)\b/.test(normMsg)) {
      const pend = listPendingSkills();
      return _reply(pend.length
        ? `Skills pendentes de aprovação: ${pend.map(p => `${p.name} (${p.description || 'sem descrição'})`).join('; ')}. Diga "aprova a skill X" pra ativar.`
        : 'Não há skills pendentes.');
    }
    // Gerar uma skill nova: "cria/gera uma skill que/pra [tarefa]"
    m = rawMsg.match(/\b(cria|criar|gera|gerar|faz|fazer|monta|construir)\b.*\bskill\b\s+(?:que|pra|para|de|chamada)?\s*(.+)/i);
    if (m && m[2] && m[2].trim().length > 3) {
      const task = m[2].trim();
      ctx.onUpdate({ message: 'Gerando a skill e passando pelos gates de segurança…' });
      const res = await compileSkill(task);
      if (!res.ok) {
        const stageTxt = { gen: 'geração', gate1: 'sintaxe (Gate 1)', gate2: 'segurança (Gate 2)' }[res.stage] || res.stage;
        return _reply(`Não consegui criar essa skill — falhou em ${stageTxt}: ${res.reason}.`);
      }
      const warn = res.warnings?.length ? ` (atenção: ${res.warnings.join(', ')})` : '';
      return _reply(`Gerei a skill "${res.name}" e ela passou nos gates de sintaxe e segurança${warn}. Está pendente da sua aprovação — diga "aprova a skill ${res.name}" pra ativar, ou "rejeita a skill ${res.name}".`);
    }
  }

  // 1. Ensinar alias
  const teach = _matchTeachAlias(rawMsg);
  if (teach) {
    setAlias(teach.trigger, teach.target);
    return _reply(`Combinado. Quando você disser "${teach.trigger}", eu faço: ${teach.target}.`);
  }

  // 2. Criar rotina confirmavel
  const newRoutine = _matchCreateRoutine(rawMsg);
  if (newRoutine) {
    const routine = setRoutine(newRoutine.name, newRoutine.phrase);
    return _reply(`Rotina "${routine.name}" salva. Quando você disser "modo ${routine.name}", eu preparo tudo e peço sua confirmação antes de executar.`);
  }

  // 2.1. Criar perfil
  const newProfile = _matchCreateProfile(rawMsg);
  if (newProfile) {
    setProfile(newProfile.name, newProfile.phrase);
    return _reply(`Perfil "${newProfile.name}" salvo. É só dizer "modo ${newProfile.name}".`);
  }

  // 2.4. Modo de Trabalho (Nativo)
  const modoTrabalhoCmd = _matchModoTrabalhoCommand(normMsg);
  if (modoTrabalhoCmd) {
    const { acao, item } = modoTrabalhoCmd;
    console.log(`  [skillFastPath] ⚡ Modo de trabalho: acao=${acao}, item=${item || ''}`);
    
    const toolArgs = { action: acao };
    if (item) {
      toolArgs.site = item;
    }

    const actionLabel = acao === 'adicionar' ? `Adicionar "${item}" ao modo de trabalho`
                     : acao === 'remover' ? `Remover "${item}" do modo de trabalho`
                     : acao === 'listar' ? 'Listar itens do modo de trabalho'
                     : 'Ativar modo de trabalho';

    return await _runActions([{
      tool: 'modo_trabalho',
      args: toolArgs,
      label: actionLabel
    }], ctx);
  }

  // 2.5. EDITAR perfil ("adiciona o gmail no modo trabalho" / "tira o notion do trabalho")
  const edit = _matchEditProfile(normMsg);
  if (edit) {
    const phrase = getProfilePhrase(edit.target);
    if (!phrase) return _reply(`Não tenho o perfil "${edit.target}".`);
    if (!edit.items.length) {
      return _reply(`O que você quer ${edit.action === 'remove' ? 'tirar' : 'adicionar'} no modo ${edit.target}? Diga o nome (ex: gmail, discord, capcut.com).`);
    }
    let items = _phraseToItems(phrase);
    if (edit.action === 'add') {
      for (const it of edit.items) if (!items.some(x => x.includes(it) || it.includes(x))) items.push(it);
    } else {
      items = items.filter(x => !edit.items.some(it => x.includes(it) || it.includes(x)));
    }
    setProfile(edit.target, _itemsToPhrase(items));
    const verb = edit.action === 'remove' ? 'Removi' : 'Adicionei';
    console.log(`  [skillFastPath] 🎛 editou perfil "${edit.target}": ${verb} ${edit.items.join(', ')}`);
    return _reply(`${verb} ${edit.items.join(', ')} no modo ${edit.target}. Agora ele abre: ${items.join(', ')}.`);
  }

  // 3. Ativar rotina com confirmacao obrigatoria
  const routineActivation = _matchActivateRoutine(normMsg);
  if (routineActivation) {
    const routine = getRoutine(routineActivation.name);
    if (routine) {
      const actions = matchActions(routine.phrase);
      if (actions.length === 0) {
        return _reply(`A rotina "${routine.name}" existe, mas ainda não consegui transformar seus passos em ações executáveis. Comando salvo: ${routine.phrase}`);
      }
      _pendingConfirm.set(sid, { actions, ts: Date.now() });
      const labels = actions.map(a => a.label).join(', ');
      return _reply(`Preparei a rotina "${routine.name}". Vou executar: ${labels}. Diga "sim" para confirmar ou "não" para cancelar.`);
    }
  }

  // 4. Ativar perfil OU expandir aliases
  let message = rawMsg;
  const activate = _matchActivateProfile(normMsg);
  if (activate) {
    const phrase = getProfilePhrase(activate.name);
    if (phrase) {
      console.log(`  [skillFastPath] 🎛 perfil "${activate.name}" → ${phrase}`);
      message = phrase;
    } else if (activate.explicit) {
      const nomes = listProfiles();
      return _reply(nomes.length
        ? `Não tenho o perfil "${activate.name}". Perfis disponíveis: ${nomes.join(', ')}.`
        : `Ainda não há perfis. Crie um dizendo: "cria o perfil ${activate.name} com vscode e github".`);
    } else {
      message = expandAliases(rawMsg); // "modo X" solto e desconhecido → não sequestra
    }
  } else {
    message = expandAliases(rawMsg);
  }

  // 5. Detecta ações diretas
  const actions = matchActions(message);
  if (actions.length === 0) return {};

  // 6. Confirmação para ações destrutivas (fechar tudo / todas as janelas)
  if (_DESTRUCTIVE.test(_norm(message))) {
    _pendingConfirm.set(sid, { actions, ts: Date.now() });
    return _reply('Quer mesmo fechar tudo? Diga "sim" para confirmar ou "não" para cancelar.');
  }

  // 7. Executa
  return await _runActions(actions, ctx);
}

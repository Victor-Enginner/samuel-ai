/**
 * userMacros — Perfis de comando + Aliases aprendidos, persistidos em JSON.
 *
 * Perfis (modos): nome → frase de comando. Ex: "trabalho" → "abre o vscode, github, notion e drive".
 *   Usado por "modo trabalho" / "ativa o perfil estudo".
 *
 * Aliases: gatilho → frase. Ex: "meu canal" → "abre studio.youtube.com".
 *   O Samuel expande o gatilho na mensagem antes de processá-la.
 *
 * Ambos ficam em data/ e sobrevivem a restart. Edite à mão se quiser.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR  = join(__dirname, '..', '..', 'data');
const PROFILES_FILE = join(DATA_DIR, 'profiles.json');
const ALIASES_FILE  = join(DATA_DIR, 'aliases.json');
const ROUTINES_FILE = join(DATA_DIR, 'routines.json');

// Perfis padrão (semeados na primeira execução; o usuário pode sobrescrever)
const DEFAULT_PROFILES = {
  trabalho: 'abre o vscode, o github, o notion e o google drive em janelas separadas',
  estudo:   'abre o youtube, o notion, o chatgpt e o google drive em janelas separadas',
  lazer:    'abre o youtube, o netflix, o spotify e o twitch em janelas separadas',
};

const DEFAULT_ROUTINES = {
  'canal dark': {
    name: 'canal dark',
    description: 'Abre o ambiente de pesquisa, criação e publicação para vídeos faceless.',
    phrase: 'abre o notion, youtube, chatgpt, gemini, canva, krea.ai, leonardo.ai, ideogram.ai, runwayml.com, elevenlabs.io, capcut.com e studio.youtube.com em janelas separadas',
    requiresConfirmation: true,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  },
};

function _readJson(file, fallback) {
  try {
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  } catch { /* corrompido → usa fallback */ }
  return fallback;
}

function _writeJson(file, data) {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch { return false; }
}

// Normaliza para casar fala (sem acento, minúsculo)
function _norm(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

// ── Perfis ────────────────────────────────────────────────────────────────────
let _profiles = null;
function _loadProfiles() {
  if (_profiles) return _profiles;
  const stored = _readJson(PROFILES_FILE, null);
  if (stored) { _profiles = stored; }
  else { _profiles = { ...DEFAULT_PROFILES }; _writeJson(PROFILES_FILE, _profiles); }
  return _profiles;
}

export function getProfilePhrase(name) {
  const profiles = _loadProfiles();
  return profiles[_norm(name)] || null;
}

export function listProfiles() {
  return Object.keys(_loadProfiles());
}

export function getAllProfiles() {
  return { ..._loadProfiles() };
}

export function setProfile(name, phrase) {
  const profiles = _loadProfiles();
  profiles[_norm(name)] = phrase.trim();
  _writeJson(PROFILES_FILE, profiles);
  return true;
}

export function deleteProfile(name) {
  const profiles = _loadProfiles();
  const key = _norm(name);
  if (!(key in profiles)) return false;
  delete profiles[key];
  _writeJson(PROFILES_FILE, profiles);
  return true;
}

// ── Aliases ─────────────────────────────────────────────────────────────────
let _aliases = null;
function _loadAliases() {
  if (_aliases) return _aliases;
  _aliases = _readJson(ALIASES_FILE, {});
  return _aliases;
}

export function setAlias(trigger, target) {
  const aliases = _loadAliases();
  aliases[_norm(trigger)] = target.trim();
  _writeJson(ALIASES_FILE, aliases);
  return true;
}

export function listAliases() {
  return { ..._loadAliases() };
}

export function deleteAlias(trigger) {
  const aliases = _loadAliases();
  const key = _norm(trigger);
  if (!(key in aliases)) return false;
  delete aliases[key];
  _writeJson(ALIASES_FILE, aliases);
  return true;
}

/**
 * Substitui qualquer gatilho de alias presente na mensagem pelo seu alvo.
 * Casa o gatilho mais longo primeiro (evita conflito parcial).
 */
export function expandAliases(message) {
  const aliases = _loadAliases();
  const triggers = Object.keys(aliases).sort((a, b) => b.length - a.length);
  let out = message;
  let normOut = _norm(out);
  for (const trig of triggers) {
    if (normOut.includes(trig)) {
      // Substitui de forma case-insensitive na string original (aprox. via normalizada)
      out = _norm(out).split(trig).join(` ${aliases[trig]} `).replace(/\s+/g, ' ').trim();
      normOut = _norm(out);
    }
  }
  return out;
}

// ── Rotinas ────────────────────────────────────────────────────────────────
let _routines = null;
function _loadRoutines() {
  if (_routines) return _routines;
  const stored = _readJson(ROUTINES_FILE, null);
  _routines = stored ? { ...DEFAULT_ROUTINES, ...stored } : { ...DEFAULT_ROUTINES };
  if (!stored) _writeJson(ROUTINES_FILE, _routines);
  return _routines;
}

export function getRoutine(name) {
  const routines = _loadRoutines();
  return routines[_norm(name)] || null;
}

export function listRoutines() {
  return Object.keys(_loadRoutines());
}

export function getAllRoutines() {
  return { ..._loadRoutines() };
}

export function setRoutine(name, phrase, options = {}) {
  const routines = _loadRoutines();
  const key = _norm(name);
  const now = new Date().toISOString();
  routines[key] = {
    name: key,
    description: String(options.description || routines[key]?.description || '').trim(),
    phrase: String(phrase || '').trim(),
    requiresConfirmation: options.requiresConfirmation !== false,
    createdAt: routines[key]?.createdAt || now,
    updatedAt: now,
  };
  _writeJson(ROUTINES_FILE, routines);
  return routines[key];
}

export function deleteRoutine(name) {
  const routines = _loadRoutines();
  const key = _norm(name);
  if (!(key in routines)) return false;
  delete routines[key];
  _writeJson(ROUTINES_FILE, routines);
  return true;
}

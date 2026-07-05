/**
 * Tool: codar
 * Aciona o agente de código `openclaude` (Claude Code que fala qualquer LLM) em modo
 * headless (`-p`) para CODAR de verdade numa pasta de projeto: criar/editar arquivos,
 * implementar features, escrever testes, refatorar e corrigir bugs.
 *
 * A ponte entre a voz do Samuel e a máquina de codar.
 *
 * Config via .env (todas opcionais):
 *   OPENCLAUDE_BIN          binário do openclaude            (default: "openclaude")
 *   OPENCLAUDE_TIMEOUT_MS   teto de tempo por tarefa         (default: 600000 = 10min)
 *   OPENCLAUDE_MODEL_LEVE   modelo p/ dificuldade "leve"     formato "provider|model" (provider opcional)
 *   OPENCLAUDE_MODEL_MEDIA  modelo p/ dificuldade "media"    ex: "anthropic|claude-sonnet-4-6"
 *   OPENCLAUDE_MODEL_PESADA modelo p/ dificuldade "pesada"   ex: "anthropic|opus"
 *   Sem config de modelo → usa o provider/modelo padrão do próprio openclaude.
 */

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import { resolve, isAbsolute } from 'path';

const DEFAULT_TIMEOUT = 600000;     // 10 min
const MAX_OUTPUT_CHARS = 12000;     // protege o contexto do Samuel

// Mapa dos modos de operação → permission-mode do openclaude
const MODOS = {
  planejar: 'plan',          // só mostra o plano, NÃO mexe em arquivo
  editar:   'acceptEdits',   // edita arquivos (reversível via git) — PADRÃO
  completo: 'bypassPermissions', // edita E roda comandos (testes etc.) — poderoso, só em pasta confiável
};

function getTimeout() {
  const v = Number(process.env.OPENCLAUDE_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_TIMEOUT;
}

/** Resolve provider/modelo: parâmetros explícitos vencem; senão dificuldade → .env; senão default do openclaude. */
function resolveModelo({ dificuldade, provider, modelo }) {
  if (modelo || provider) return { provider: provider || null, modelo: modelo || null };

  const tier = String(dificuldade || '').toLowerCase();
  const envKey = { leve: 'OPENCLAUDE_MODEL_LEVE', media: 'OPENCLAUDE_MODEL_MEDIA', 'média': 'OPENCLAUDE_MODEL_MEDIA', pesada: 'OPENCLAUDE_MODEL_PESADA' }[tier];
  const val = envKey ? process.env[envKey] : null;
  if (!val) return { provider: null, modelo: null };

  const i = val.indexOf('|'); // separador inequívoco (nomes de modelo podem ter ":")
  if (i === -1) return { provider: null, modelo: val.trim() };
  return { provider: val.slice(0, i).trim() || null, modelo: val.slice(i + 1).trim() || null };
}

export default {
  name: 'codar',
  description: 'Aciona o agente de código openclaude para CODAR numa pasta de projeto: criar/editar arquivos, implementar funcionalidades, escrever testes, refatorar ou corrigir bugs. Use quando o usuário pedir para programar/desenvolver algo num projeto (ex: "cria a rota de login no ELITE-ROLETA", "escreve testes pra tal arquivo", "corrige o bug X"). Param "modo": "planejar" (só mostra o plano, não mexe em nada), "editar" (edita arquivos — PADRÃO), "completo" (edita e roda comandos — poderoso). Param "dificuldade" (leve/media/pesada) escolhe o modelo. Combina com os meta-prompts de prompt-os/ e a biblioteca coding-prompts/.',
  parameters: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description: 'A tarefa de código, em linguagem natural. Pode ser o conteúdo de um prompt da biblioteca coding-prompts/ já preenchido.',
      },
      pasta: {
        type: 'string',
        description: 'Caminho da pasta do projeto onde codar (ex: C:\\Users\\Victor Ads\\Desktop\\ELITE-ROLETA). Se omitido, usa a pasta atual.',
      },
      modo: {
        type: 'string',
        enum: ['planejar', 'editar', 'completo'],
        description: 'planejar = só o plano; editar = edita arquivos (padrão); completo = edita e roda comandos (use só em pasta confiável).',
      },
      dificuldade: {
        type: 'string',
        enum: ['leve', 'media', 'pesada'],
        description: 'Escolhe o modelo via .env: leve (rascunho/volume), media, pesada (delicado). Sem isso, usa o modelo padrão do openclaude.',
      },
      modelo: { type: 'string', description: 'Override direto do modelo (ex: claude-opus-4-8). Vence "dificuldade".' },
      provider: { type: 'string', description: 'Override direto do provider (anthropic, openai, gemini, ollama, mistral...).' },
    },
    required: ['prompt'],
  },

  // Tarefa de código leva minutos: declara o próprio teto (+ margem) pro executor
  // não cortar em 30s. Mata o processo por dentro antes desse teto.
  timeoutMs() {
    return getTimeout() + 5000;
  },

  async execute({ prompt, pasta, modo = 'editar', dificuldade, modelo, provider } = {}) {
    if (!prompt || !String(prompt).trim()) {
      return { error: 'Forneça a tarefa de código (prompt).' };
    }

    // Resolve e valida a pasta do projeto
    const cwd = pasta ? (isAbsolute(pasta) ? pasta : resolve(process.cwd(), pasta)) : process.cwd();
    if (pasta && !existsSync(cwd)) {
      return { error: `Pasta não encontrada: ${cwd}` };
    }

    const bin = process.env.OPENCLAUDE_BIN || 'openclaude';
    const permMode = MODOS[modo] || MODOS.editar;
    const resolved = resolveModelo({ dificuldade, provider, modelo });

    // openclaude headless (-p) exige a chave do provider no AMBIENTE (ex.: --provider
    // mistral → MISTRAL_API_KEY). O Samuel já carrega o .env no process.env, então a
    // chave flui pro filho; mas se faltar, devolve erro claro em vez do erro cru do CLI.
    if (resolved.provider) {
      const KEY_BY_PROVIDER = {
        mistral:   ['MISTRAL_API_KEY'],
        anthropic: ['ANTHROPIC_API_KEY'],
        openai:    ['OPENAI_API_KEY'],
        gemini:    ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
        deepseek:  ['DEEPSEEK_API_KEY'],
      };
      const need = KEY_BY_PROVIDER[resolved.provider.toLowerCase()];
      if (need && !need.some((k) => process.env[k])) {
        return { error: `Provider "${resolved.provider}" precisa de ${need[0]} no ambiente, mas não está definida. Confira o .env do Samuel.` };
      }
    }

    // Só flags controladas entram no comando; o prompt vai por STDIN (sem inferno de
    // aspas e sem injeção via prompt). String única + shell:true é o padrão do projeto
    // (igual python_skill) e evita o aviso DEP0190 de args[] com shell.
    const parts = [bin, '-p', '--output-format', 'text', '--permission-mode', permMode];
    if (resolved.provider) parts.push('--provider', resolved.provider);
    if (resolved.modelo) parts.push('--model', resolved.modelo);
    const command = parts.join(' ');

    const modeloLabel = `${resolved.provider || '(provider padrão)'} / ${resolved.modelo || '(modelo padrão)'}`;
    const timeout = getTimeout();

    return await new Promise((resolvePromise) => {
      let stdout = '';
      let stderr = '';
      let done = false;

      const finish = (res) => {
        if (done) return;
        done = true;
        clearTimeout(killer);
        resolvePromise(res);
      };

      const child = spawn(command, { cwd, shell: true, windowsHide: true });

      const killer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        finish({
          error: `openclaude excedeu ${Math.round(timeout / 1000)}s e foi interrompido.`,
          timedOut: true, // sinaliza ao executor: NÃO re-tentar (tarefa cara)
        });
      }, timeout);

      child.stdout.on('data', (d) => {
        stdout += d.toString();
        if (stdout.length > MAX_OUTPUT_CHARS) stdout = stdout.slice(-MAX_OUTPUT_CHARS);
      });
      child.stderr.on('data', (d) => { stderr += d.toString(); });

      // Binário ausente / não no PATH cai aqui (erro de spawn, barato)
      child.on('error', (err) => {
        finish({ error: `Não consegui executar "${bin}". Está instalado e no PATH? (${err.message})` });
      });

      child.on('close', (code) => {
        const saida = stdout.trim();
        if (code === 0) {
          finish({ sucesso: true, modo, modelo: modeloLabel, pasta: cwd, saida });
        } else {
          // Rodou mas falhou: retorna SEM a chave `error` pra NÃO disparar os 3 retries do executor
          finish({
            sucesso: false,
            codigo: code,
            modo,
            pasta: cwd,
            saida: saida || null,
            erro_stderr: stderr.trim() || null,
          });
        }
      });

      // Manda a tarefa pelo stdin e fecha (openclaude -p lê do pipe)
      try {
        child.stdin.write(String(prompt));
        child.stdin.end();
      } catch { /* se o child morreu antes, o handler 'error'/'close' resolve */ }
    });
  },
};

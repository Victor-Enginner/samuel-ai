/**
 * Tool: sherlock_selfcheck (DEFENSIVO)
 * Verifica a PROPRIA exposicao publica do usuario/projeto em fontes abertas.
 * 100% leitura: consulta APIs/sites publicos, nunca testa credencial, nunca
 * invade nada, nunca envia payload. Rate-limit + timeout + sem PII em log.
 * Acoes: github_user (perfil+repos publicos), gravatar (vazamento de email
 * reverso via hash — so consulta se o usuario fornecer o PROPRIO email),
 * haveibeenpwned_status (orienta consulta manual — API exige chave),
 * checklist (guia de higiene OSINT).
 */
import http from 'http';
import https from 'https';
import { createHash } from 'crypto';

function fetchJson(url, timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url,
      { headers: { 'User-Agent': 'Samuel-AI-SelfCheck/1.0', Accept: 'application/json' } },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('Resposta nao-JSON')); } });
      });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}
let _fetchImpl = fetchJson;
export function __setFetchJson(fn) { _fetchImpl = fn || fetchJson; }
export function __resetFetchJson() { _fetchImpl = fetchJson; }

const GH_USER_RE = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function maskEmail(e) {
  const [u, d] = String(e).split('@');
  return (u ? u.slice(0, 2) + '***' : '***') + '@' + d;
}

export async function runSherlockSelfcheck({ action = 'checklist', github_user, email } = {}) {
  if (action === 'checklist') {
    return {
      success: true, action,
      itens: [
        'Remova tokens/chaves de commits antigos (gitleaks + git filter-repo).',
        'Ative 2FA no GitHub e revise tokens com escopo minimo.',
        'Confira o que seu perfil expoe: bio, email publico, empresa, localizacao.',
        'Repositórios forkados podem vazar .env via historico — audite com trufflehog.',
        'Emails reutilizados vazam em breaches — consulte haveibeenpwned.com manualmente.',
      ],
      message: 'Checklist OSINT defensivo: 5 acoes para reduzir sua superficie publica.',
    };
  }
  if (action === 'github_user') {
    if (!github_user || !GH_USER_RE.test(String(github_user).trim())) {
      return { success: false, action, error: 'github_user invalido (letras, numeros, hifen, max 39).' };
    }
    const u = String(github_user).trim();
    try {
      const p = await _fetchImpl('https://api.github.com/users/' + encodeURIComponent(u), 9000);
      const exposto = [];
      if (p.email) exposto.push('email publico: ' + p.email);
      if (p.blog) exposto.push('blog/site: ' + p.blog);
      if (p.company) exposto.push('empresa: ' + p.company);
      if (p.location) exposto.push('localizacao: ' + p.location);
      if (p.twitter_username) exposto.push('twitter: ' + p.twitter_username);
      return {
        success: true, action, usuario: p.login, nome: p.name || '',
        perfil_criado_em: p.created_at || '', repos_publicos: p.public_repos,
        exposto, total_exposto: exposto.length,
        message: exposto.length
          ? 'Perfil @' + p.login + ' expoe ' + exposto.length + ' campo(s): ' + exposto.join(' | ') + '. Avalie ocultar o sensivel.'
          : 'Perfil @' + p.login + ' sem email/blog/empresa/localizacao publicos. Boa higiene.',
      };
    } catch (e) { return { success: false, action, error: 'Usuario nao encontrado ou GitHub indisponivel.' }; }
  }
  if (action === 'gravatar') {
    if (!email || !EMAIL_RE.test(String(email).trim())) {
      return { success: false, action, error: 'Informe seu PROPRIO email para checar o avatar publico associado.' };
    }
    const hash = createHash('md5').update(String(email).trim().toLowerCase()).digest('hex');
    return {
      success: true, action, email_mascarado: maskEmail(email),
      message: 'Hash Gravatar do seu email calculado localmente. Consulte manualmente: https://gravatar.com/' + hash + ' — se exibir foto/nome, esse email esta vinculavel publicamente.',
      url_publica: 'https://gravatar.com/' + hash,
    };
  }
  if (action === 'haveibeenpwned_status') {
    return {
      success: true, action,
      message: 'HaveIBeenPwned exige chave de API para consulta automatica. Va a https://haveibeenpwned.com e consulte SEU email manualmente. Nunca informe senhas nesse site.',
      url: 'https://haveibeenpwned.com',
    };
  }
  return { success: false, action, error: 'Acao invalida.' };
}

export default {
  name: 'sherlock_selfcheck',
  description: 'DEFENSIVO: verifica sua propria exposicao publica (perfil GitHub, Gravatar do seu email, orientacao HaveIBeenPwned, checklist OSINT). Somente leitura de fontes abertas, sem testes de invasao.',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['github_user', 'gravatar', 'haveibeenpwned_status', 'checklist'] },
      github_user: { type: 'string' },
      email: { type: 'string' },
    },
    required: ['action'],
  },
  async execute(args) { return await runSherlockSelfcheck(args || {}); },
};
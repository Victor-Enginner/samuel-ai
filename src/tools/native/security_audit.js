/**
 * Tool: security_audit
 * Estágio 11 — DevSecOps & Security Guardrail
 * Realiza auditorias estáticas de código (SAST), varredura de segredos/chaves de API expostas,
 * integridade de arquivos .env e relatório unificado de postura de segurança.
 */

import fs from 'fs';
import path from 'path';

// Padrões de detecção de segredos expostos (inspirado em Gitleaks e TruffleHog)
const SECRET_PATTERNS = [
  { name: 'OpenAI API Key', regex: /sk-[a-zA-Z0-9]{32,}/g, severity: 'CRITICAL' },
  { name: 'OpenRouter API Key', regex: /sk-or-v1-[a-zA-Z0-9]{16,}/g, severity: 'CRITICAL' },
  { name: 'Groq API Key', regex: /gsk_[a-zA-Z0-9]{20,}/g, severity: 'CRITICAL' },
  { name: 'Google/Gemini API Key', regex: /AIza[a-zA-Z0-9_-]{20,}/g, severity: 'CRITICAL' },
  { name: 'Anthropic API Key', regex: /sk-ant-[a-zA-Z0-9_-]{20,}/g, severity: 'CRITICAL' },
  { name: 'HuggingFace Token', regex: /hf_[a-zA-Z0-9]{20,}/g, severity: 'CRITICAL' },
  { name: 'Generic API Key', regex: /api[_-]?key\s*[:=]\s*['"]([a-zA-Z0-9_\-]{16,})['"]/gi, severity: 'HIGH' },
  { name: 'AWS Access Key ID', regex: /AKIA[0-9A-Z]{16}/g, severity: 'CRITICAL' },
  { name: 'GitHub Personal Access Token', regex: /gh[pousr]_[a-zA-Z0-9]{36,}/g, severity: 'CRITICAL' },
  { name: 'Discord/Slack Token (xox)', regex: /xox[baprs]-[a-zA-Z0-9-]{10,}/g, severity: 'CRITICAL' },
  { name: 'JSON Web Token (JWT)', regex: /eyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g, severity: 'HIGH' },
  { name: 'RSA/EC Private Key Header', regex: /-----BEGIN\s+(RSA|EC|OPENSSH|PRIVATE)\s+KEY-----/gi, severity: 'CRITICAL' },
  { name: 'Hardcoded Secret / Password', regex: /(secret|password|passwd|token)\s*[:=]\s*['"]([^'"]{6,})['"]/gi, severity: 'MEDIUM' }
];

// Padrões SAST de código arriscado ou vulnerável (inspirado em Semgrep e Anthropic Cybersecurity Skills)
const SAST_PATTERNS = [
  { name: 'Uso Perigoso de eval()', regex: /\beval\s*\(/g, description: 'Permite execução arbitrária de código dinâmico (RCE).', severity: 'CRITICAL' },
  { name: 'Execução de Shell sem Sanitização', regex: /child_process\.(exec|execSync)\s*\(\s*`[^`]*\$/g, description: 'Potencial injeção de comandos de shell.', severity: 'CRITICAL' },
  { name: 'shell:true com entrada dinâmica', regex: /shell\s*:\s*true/g, description: 'Subprocesso com shell — auditar se recebe input do LLM/usuário sem allowlist.', severity: 'HIGH' },
  { name: 'Concatenação de SQL Insegura', regex: /(SELECT|INSERT|UPDATE|DELETE)\s+.*?\+\s*[a-zA-Z0-9_]+/gi, description: 'Risco de SQL Injection via concatenação direta de strings.', severity: 'HIGH' },
  { name: 'Substituição de Verificação SSL/TLS', regex: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]0['"]/g, description: 'Desabilita validação de certificados SSL/TLS, permitindo MITM.', severity: 'HIGH' },
  { name: 'CORS Permissivo Wildcard (*)', regex: /Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/gi, description: 'Permite acesso de qualquer origem à API.', severity: 'MEDIUM' },
  { name: 'Uso de dangerouslySetInnerHTML em React', regex: /dangerouslySetInnerHTML\s*=/g, description: 'Possível vulnerabilidade Cross-Site Scripting (XSS).', severity: 'MEDIUM' },
  { name: 'innerHTML sem sanitização', regex: /\.innerHTML\s*=/g, description: 'XSS potencial — prefira textContent ou sanitize.', severity: 'MEDIUM' },
  { name: 'bypassPermissions em agente de código', regex: /bypassPermissions/g, description: 'Agente de código com permissões totais — restrinja a pastas confiáveis.', severity: 'HIGH' },
];

// Extensões de arquivos para ignorar
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next']);
const ALLOWED_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.env', '.py', '.html', '.css', '.md']);

function scanDirectory(dirPath, maxFiles = 150) {
  const fileList = [];
  function _walk(currentDir) {
    if (fileList.length >= maxFiles) return;
    try {
      const items = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const item of items) {
        if (IGNORED_DIRS.has(item.name)) continue;
        const fullPath = path.join(currentDir, item.name);
        if (item.isDirectory()) {
          _walk(fullPath);
        } else if (item.isFile() && ALLOWED_EXTS.has(path.extname(item.name))) {
          fileList.push(fullPath);
        }
      }
    } catch { /* ok */ }
  }
  _walk(dirPath);
  return fileList;
}

export async function runSecurityAudit({ action = 'full_audit', targetDir = process.cwd() } = {}) {
  const root = path.resolve(targetDir);
  const files = scanDirectory(root);

  const findings = {
    secrets: [],
    sast: [],
    envCheck: { status: 'OK', issues: [] },
    summary: { totalFilesScanned: files.length, criticalCount: 0, highCount: 0, mediumCount: 0, score: 100 }
  };

  // 1. Audit Secrets
  if (action === 'scan_secrets' || action === 'full_audit') {
    for (const filePath of files) {
      try {
        const relPath = path.relative(root, filePath);
        const content = fs.readFileSync(filePath, 'utf8');
        for (const pattern of SECRET_PATTERNS) {
          pattern.regex.lastIndex = 0;
          let match;
          while ((match = pattern.regex.exec(content)) !== null) {
            // Ignora falsos positivos em arquivos .env.example ou testes de exemplo
            if (relPath.endsWith('.example') && match[0].includes('your_')) continue;
            findings.secrets.push({
              rule: pattern.name,
              severity: pattern.severity,
              file: relPath,
              snippet: match[0].slice(0, 40) + '...'
            });
            if (pattern.severity === 'CRITICAL') findings.summary.criticalCount++;
            else if (pattern.severity === 'HIGH') findings.summary.highCount++;
            else findings.summary.mediumCount++;
          }
        }
      } catch { /* ok */ }
    }
  }

  // 2. Audit SAST
  if (action === 'sast_audit' || action === 'full_audit') {
    for (const filePath of files) {
      try {
        const relPath = path.relative(root, filePath);
        const content = fs.readFileSync(filePath, 'utf8');
        for (const pattern of SAST_PATTERNS) {
          pattern.regex.lastIndex = 0;
          let match;
          while ((match = pattern.regex.exec(content)) !== null) {
            findings.sast.push({
              rule: pattern.name,
              severity: pattern.severity,
              description: pattern.description,
              file: relPath,
              snippet: match[0].slice(0, 50)
            });
            if (pattern.severity === 'CRITICAL') findings.summary.criticalCount++;
            else if (pattern.severity === 'HIGH') findings.summary.highCount++;
            else findings.summary.mediumCount++;
          }
        }
      } catch { /* ok */ }
    }
  }

  // 3. Env Check
  if (action === 'env_check' || action === 'full_audit') {
    const envPath = path.join(root, '.env');
    const envExamplePath = path.join(root, '.env.example');

    if (fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
      try {
        const envKeys = new Set(fs.readFileSync(envPath, 'utf8').split('\n').map(l => l.split('=')[0].trim()).filter(Boolean));
        const exampleKeys = fs.readFileSync(envExamplePath, 'utf8').split('\n').map(l => l.split('=')[0].trim()).filter(Boolean);
        
        for (const k of exampleKeys) {
          if (!k.startsWith('#') && !envKeys.has(k)) {
            findings.envCheck.issues.push(`Variável "${k}" definida no .env.example mas ausente no .env local.`);
          }
        }
      } catch { /* ok */ }
    }
  }

  // Calcula Security Score (0 a 100)
  const penalty = (findings.summary.criticalCount * 25) + (findings.summary.highCount * 10) + (findings.summary.mediumCount * 3);
  findings.summary.score = Math.max(0, 100 - penalty);

  let statusMsg = `Auditoria concluída (${files.length} arquivos analisados). Pontuação de Segurança: ${findings.summary.score}/100. `;
  if (findings.summary.criticalCount > 0 || findings.summary.highCount > 0) {
    statusMsg += `Encontrados: ${findings.summary.criticalCount} alertas CRÍTICOS e ${findings.summary.highCount} ALTO impacto.`;
  } else {
    statusMsg += `Nenhum vazamento crítico ou vulnerabilidade alta detectada.`;
  }

  return {
    success: true,
    score: findings.summary.score,
    message: statusMsg,
    report: findings
  };
}

export default {
  name: 'security_audit',
  description: 'Estágio 11 DevSecOps: Realiza auditorias de segurança no código do projeto. Suporta varredura de segredos/chaves de API expostas, análise estática SAST de vulnerabilidades e verificação de arquivos de ambiente .env.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação da auditoria: "scan_secrets" (buscar credenciais/chaves expostas), "sast_audit" (verificar vulnerabilidades de código), "env_check" (auditar .env vs .env.example), "mitre_simulacao" (simulação Red Team vs Blue Team - Chimera NDSS 2026) ou "full_audit" (executar todas).',
        enum: ['scan_secrets', 'sast_audit', 'env_check', 'full_audit', 'mitre_simulacao']
      },
      targetDir: {
        type: 'string',
        description: 'Caminho do diretório a auditar (opcional, o padrão é a raiz do projeto).'
      }
    },
    required: ['action']
  },

  async execute({ action = 'full_audit', targetDir }) {
    if (action === 'mitre_simulacao') {
      const chimera = await import('./chimera_engine.js');
      return await chimera.default.execute({ action: 'simulacao_mitre' });
    }
    return await runSecurityAudit({ action, targetDir });
  }
};

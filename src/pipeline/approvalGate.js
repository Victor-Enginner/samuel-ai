/**
 * Estágio 6 — Approval Gate
 * Tools sensíveis precisam de aprovação do usuário
 */

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
let config;
try {
  config = JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf-8'));
} catch {
  config = { pipeline: { approval_required_for: ['file_delete', 'system_exec', 'skill_create'] } };
}

const SENSITIVE_TOOLS = config.pipeline?.approval_required_for || ['file_delete', 'system_exec', 'skill_create'];

export async function approvalGate(ctx) {
  if (!ctx.plan || ctx.plan.length === 0) return {};

  // Verifica se alguma tool no plano é sensível
  const sensitiveInPlan = ctx.plan.filter(tc => {
    const toolName = tc.function?.name;
    return SENSITIVE_TOOLS.includes(toolName);
  });

  if (sensitiveInPlan.length > 0) {
    const toolNames = sensitiveInPlan.map(tc => tc.function?.name).join(', ');
    console.log(`  [approvalGate] Tools sensíveis detectadas: ${toolNames}`);
    
    // Por enquanto aprova automaticamente mas notifica
    // Na Fase 2 isso vai pausar e pedir aprovação real via WebSocket
    ctx.onUpdate({
      type: 'notice',
      message: `⚠️ Executando ação sensível: ${toolNames}`,
    });
  }

  return {};
}

const RETENTION_DAYS = 62;

function finiteNonNegative(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function roundUsd(value) {
  return Math.round(finiteNonNegative(value) * 1_000_000) / 1_000_000;
}

function dateKey(timestamp) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthKey(timestamp) {
  return dateKey(timestamp).slice(0, 7);
}

export function estimateTokens(value) {
  if (value == null) return 0;
  let text;
  try { text = typeof value === 'string' ? value : JSON.stringify(value); }
  catch { text = String(value); }
  return text.length > 0 ? Math.max(1, Math.ceil(text.length / 4)) : 0;
}

export function normalizeTokenUsage(usage, { inputFallback = 0, outputFallback = 0 } = {}) {
  const input = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.prompt_eval_count);
  const output = Number(usage?.completion_tokens ?? usage?.output_tokens ?? usage?.eval_count);
  const hasInput = Number.isFinite(input) && input >= 0;
  const hasOutput = Number.isFinite(output) && output >= 0;
  return {
    inputTokens: Math.round(hasInput ? input : finiteNonNegative(inputFallback)),
    outputTokens: Math.round(hasOutput ? output : finiteNonNegative(outputFallback)),
    estimated: !(hasInput && hasOutput),
  };
}

function parseRates(env) {
  let custom = {};
  try {
    const parsed = JSON.parse(String(env.LLM_PROVIDER_RATES_USD_JSON || '{}'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) custom = parsed;
  } catch { /* configuração inválida é reportada pelo envCheck */ }

  const normalized = {};
  for (const [name, value] of Object.entries(custom)) {
    const input = typeof value === 'number' ? value : value?.input;
    const output = typeof value === 'number' ? value : value?.output;
    if (Number.isFinite(Number(input)) && Number(input) >= 0 && Number.isFinite(Number(output)) && Number(output) >= 0) {
      normalized[name] = { input: Number(input), output: Number(output) };
    }
  }
  return normalized;
}

function providerFamily(name) {
  if (name.startsWith('groq')) return 'groq';
  if (name.startsWith('gemini')) return 'gemini';
  if (name.startsWith('ollama')) return 'ollama';
  if (name.startsWith('or_')) return 'openrouter_free';
  return name;
}

function resolveRate(provider, local, env) {
  if (local || provider.startsWith('ollama') || provider === 'odysseus' || provider.startsWith('or_')) {
    return { input: 0, output: 0, source: 'known_free' };
  }
  const rates = parseRates(env);
  const configured = rates[provider] || rates[providerFamily(provider)] || rates.default;
  return configured ? { ...configured, source: 'configured' } : null;
}

function emptyMetrics() {
  return {
    calls: 0,
    responses: 0,
    failures: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    pricedResponses: 0,
    unpricedResponses: 0,
    estimatedResponses: 0,
    latencyTotalMs: 0,
    latencySamples: 0,
    lastTs: null,
  };
}

function emptyDay() {
  return { ...emptyMetrics(), providers: {} };
}

function addMetrics(target, source) {
  for (const key of [
    'calls', 'responses', 'failures', 'inputTokens', 'outputTokens', 'costUsd',
    'pricedResponses', 'unpricedResponses', 'estimatedResponses', 'latencyTotalMs', 'latencySamples',
  ]) target[key] += finiteNonNegative(source?.[key]);
  target.lastTs = Math.max(finiteNonNegative(target.lastTs), finiteNonNegative(source?.lastTs)) || null;
  return target;
}

function publicMetrics(metrics) {
  return {
    calls: Math.round(metrics.calls),
    responses: Math.round(metrics.responses),
    failures: Math.round(metrics.failures),
    inputTokens: Math.round(metrics.inputTokens),
    outputTokens: Math.round(metrics.outputTokens),
    totalTokens: Math.round(metrics.inputTokens + metrics.outputTokens),
    costUsd: roundUsd(metrics.costUsd),
    pricedResponses: Math.round(metrics.pricedResponses),
    unpricedResponses: Math.round(metrics.unpricedResponses),
    estimatedResponses: Math.round(metrics.estimatedResponses),
    avgLatencyMs: metrics.latencySamples > 0 ? Math.round(metrics.latencyTotalMs / metrics.latencySamples) : 0,
    lastTs: metrics.lastTs || null,
  };
}

function budgetView(limitUsd, spentUsd, period, coverageComplete) {
  const limit = finiteNonNegative(limitUsd);
  if (limit <= 0) return { period, enabled: false, limitUsd: 0, spentUsd: roundUsd(spentUsd), percent: 0, status: 'disabled', coverageComplete };
  const percent = Math.max(0, Math.round((spentUsd / limit) * 1000) / 10);
  return {
    period,
    enabled: true,
    limitUsd: roundUsd(limit),
    spentUsd: roundUsd(spentUsd),
    percent,
    status: percent >= 100 ? 'exceeded' : percent >= 80 ? 'warning' : 'ok',
    coverageComplete,
  };
}

function sanitizeLoadedState(value) {
  const state = { version: 1, days: {}, alertsSent: {} };
  if (!value || typeof value !== 'object') return state;
  for (const [day, raw] of Object.entries(value.days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !raw || typeof raw !== 'object') continue;
    const clean = emptyDay();
    addMetrics(clean, raw);
    for (const [provider, metrics] of Object.entries(raw.providers || {})) {
      if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(provider)) continue;
      clean.providers[provider] = addMetrics(emptyMetrics(), metrics);
    }
    state.days[day] = clean;
  }
  for (const [key, sent] of Object.entries(value.alertsSent || {})) {
    if (sent === true && /^(day|month):\d{4}-\d{2}(?:-\d{2})?:(80|100)$/.test(key)) state.alertsSent[key] = true;
  }
  return state;
}

export function createUsageLedger({ env = process.env, now = () => Date.now(), initialState = null } = {}) {
  let state = sanitizeLoadedState(initialState);

  function prune() {
    const cutoff = dateKey(now() - (RETENTION_DAYS - 1) * 24 * 60 * 60 * 1000);
    for (const day of Object.keys(state.days)) if (day < cutoff) delete state.days[day];
    for (const key of Object.keys(state.alertsSent)) {
      const period = key.split(':')[1];
      if (period.length === 10 && period < cutoff) delete state.alertsSent[key];
      if (period.length === 7 && period < cutoff.slice(0, 7)) delete state.alertsSent[key];
    }
  }

  function aggregate(periodPrefix) {
    const total = emptyMetrics();
    const providers = {};
    for (const [day, bucket] of Object.entries(state.days)) {
      if (!day.startsWith(periodPrefix)) continue;
      addMetrics(total, bucket);
      for (const [name, metrics] of Object.entries(bucket.providers || {})) {
        providers[name] = addMetrics(providers[name] || emptyMetrics(), metrics);
      }
    }
    return {
      ...publicMetrics(total),
      providers: Object.entries(providers)
        .map(([provider, metrics]) => ({ provider, ...publicMetrics(metrics) }))
        .sort((a, b) => b.calls - a.calls || a.provider.localeCompare(b.provider)),
    };
  }

  function budgetAlerts(today, month) {
    const alerts = [];
    const coverageComplete = today.unpricedResponses === 0 && month.unpricedResponses === 0;
    const periods = [
      ['day', dateKey(now()), finiteNonNegative(env.LLM_DAILY_BUDGET_USD), today.costUsd],
      ['month', monthKey(now()), finiteNonNegative(env.LLM_MONTHLY_BUDGET_USD), month.costUsd],
    ];
    for (const [kind, key, limit, spent] of periods) {
      if (limit <= 0) continue;
      const ratio = spent / limit;
      const threshold = ratio >= 1 ? 100 : ratio >= 0.8 ? 80 : 0;
      if (!threshold) continue;
      const alertKey = `${kind}:${key}:${threshold}`;
      if (state.alertsSent[alertKey]) continue;
      state.alertsSent[alertKey] = true;
      alerts.push({
        period: kind,
        threshold,
        coverageComplete,
        message: threshold >= 100
          ? `O orçamento ${kind === 'day' ? 'de hoje' : 'do mês'} chegou ao limite configurado.`
          : `O orçamento ${kind === 'day' ? 'de hoje' : 'do mês'} atingiu 80%.`,
      });
    }
    return alerts;
  }

  return {
    load(value) {
      state = sanitizeLoadedState(value);
      prune();
    },
    record({
      provider, profile = 'unknown', success, latencyMs = 0,
      inputTokens = 0, outputTokens = 0, estimated = true,
      errorType = null, local = false,
    }) {
      if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(String(provider || ''))) return { alerts: [] };
      prune();
      const ts = now();
      const day = dateKey(ts);
      const bucket = state.days[day] || (state.days[day] = emptyDay());
      const byProvider = bucket.providers[provider] || (bucket.providers[provider] = emptyMetrics());
      const targets = [bucket, byProvider];
      for (const target of targets) {
        target.calls++;
        target.lastTs = ts;
        if (success) {
          target.responses++;
          target.inputTokens += finiteNonNegative(inputTokens);
          target.outputTokens += finiteNonNegative(outputTokens);
          if (estimated) target.estimatedResponses++;
          target.latencyTotalMs += finiteNonNegative(latencyMs);
          target.latencySamples++;
        } else {
          target.failures++;
        }
      }
      if (success) {
        const rate = resolveRate(provider, local, env);
        if (rate) {
          const cost = (finiteNonNegative(inputTokens) * rate.input + finiteNonNegative(outputTokens) * rate.output) / 1_000_000;
          for (const target of targets) { target.costUsd += cost; target.pricedResponses++; }
        } else {
          for (const target of targets) target.unpricedResponses++;
        }
      }
      byProvider.lastProfile = String(profile).slice(0, 40);
      byProvider.lastErrorType = success ? null : String(errorType || 'unknown').slice(0, 40);
      const today = aggregate(day);
      const month = aggregate(monthKey(ts));
      return { alerts: budgetAlerts(today, month) };
    },
    snapshot() {
      prune();
      const todayKey = dateKey(now());
      const currentMonth = monthKey(now());
      const today = aggregate(todayKey);
      const month = aggregate(currentMonth);
      const coverageComplete = today.unpricedResponses === 0 && month.unpricedResponses === 0;
      return {
        retentionDays: RETENTION_DAYS,
        today: { key: todayKey, ...today },
        month: { key: currentMonth, ...month },
        budget: {
          action: 'warn',
          coverageComplete,
          daily: budgetView(env.LLM_DAILY_BUDGET_USD, today.costUsd, 'day', today.unpricedResponses === 0),
          monthly: budgetView(env.LLM_MONTHLY_BUDGET_USD, month.costUsd, 'month', month.unpricedResponses === 0),
        },
      };
    },
    toJSON() {
      prune();
      return JSON.parse(JSON.stringify(state));
    },
  };
}

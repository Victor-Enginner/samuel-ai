/**
 * Tool: system_info
 * Retorna informações do sistema (hora, data, OS, etc.)
 */

import os from 'os';

export default {
  name: 'system_info',
  description: 'Retorna informações do sistema: hora, data, OS, CPU, memória RAM disponível',
  parameters: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        enum: ['all', 'time', 'date', 'cpu', 'memory', 'os'],
        description: 'Tipo de informação desejada',
      },
    },
    required: [],
  },

  async execute({ type = 'all' } = {}) {
    const now = new Date();

    const info = {
      time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      date: now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      os: `${os.type()} ${os.release()}`,
      cpu: os.cpus()[0]?.model || 'Desconhecido',
      cpu_cores: os.cpus().length,
      memory_total_gb: (os.totalmem() / 1024 / 1024 / 1024).toFixed(1),
      memory_free_gb: (os.freemem() / 1024 / 1024 / 1024).toFixed(1),
      memory_used_percent: Math.round((1 - os.freemem() / os.totalmem()) * 100),
      hostname: os.hostname(),
      platform: os.platform(),
      uptime_hours: (os.uptime() / 3600).toFixed(1),
    };

    if (type === 'time') return { time: info.time };
    if (type === 'date') return { date: info.date };
    if (type === 'cpu') return { cpu: info.cpu, cores: info.cpu_cores };
    if (type === 'memory') return {
      total: `${info.memory_total_gb} GB`,
      free: `${info.memory_free_gb} GB`,
      used: `${info.memory_used_percent}%`,
    };
    if (type === 'os') return { os: info.os, platform: info.platform, hostname: info.hostname };

    return info;
  },
};

/**
 * Tool: lembrete_criar
 * Cria agendamentos e lembretes persistidos no SQLite.
 * Suporta linguagem natural PT-BR: "em 10 minutos", "às 20h", "todo dia às 8h".
 */

import { schedules } from '../../memory/index.js';
import { parseScheduleExpression } from '../../proactive/reminders.js';

export default {
  name: 'lembrete_criar',
  description: 'Cria lembretes e agendamentos. Exemplos: "me lembre de tomar remédio às 20h todos os dias", "avise-me em 10 minutos", "agende para amanhã às 8h: reunião".',
  parameters: {
    type: 'object',
    properties: {
      mensagem: {
        type: 'string',
        description: 'O que o lembrete deve dizer. Ex: "Tomar remédio"',
      },
      quando: {
        type: 'string',
        description: 'Quando disparar. Ex: "às 20h", "em 10 minutos", "amanhã às 8h", "todo dia às 20h"',
      },
      tipo: {
        type: 'string',
        enum: ['notify', 'tts', 'all'],
        description: 'notify=só notificação, tts=fala em voz alta, all=ambos (padrão: all)',
      },
    },
    required: ['mensagem', 'quando'],
  },

  async execute({ mensagem, quando, tipo = 'all' }) {
    if (!mensagem) return { error: 'Informe a mensagem do lembrete.' };
    if (!quando)   return { error: 'Informe quando deve disparar.' };

    const parsed = parseScheduleExpression(quando);

    if (!parsed.runAt && !parsed.cron) {
      return { error: `Não entendi o horário "${quando}". Tente: "às 20h", "em 10 minutos", "amanhã às 8h", "todo dia às 20h".` };
    }

    const id = schedules.add({
      label:      mensagem,
      runAt:      parsed.runAt,
      cron:       parsed.cron,
      repeat:     parsed.repeat,
      actionType: tipo,
      payload:    { message: mensagem },
    });

    // Formata a hora de disparo para confirmação
    let horaTexto = '';
    if (parsed.runAt) {
      horaTexto = new Date(parsed.runAt).toLocaleString('pt-BR', {
        weekday: 'long', day: '2-digit', month: '2-digit',
        hour: '2-digit', minute: '2-digit',
      });
    }

    const repeatStr = parsed.repeat ? ' (repetindo todo dia)' : '';
    return {
      success:  true,
      id,
      message:  `Lembrete agendado${horaTexto ? ` para ${horaTexto}` : ''}${repeatStr}: "${mensagem}"`,
      runAt:    parsed.runAt,
      repeat:   parsed.repeat,
    };
  },
};

/**
 * Tool: video_renderizar
 * Renderiza um vídeo MP4 EXPLICATIVO de verdade (slides + narração local + legendas) e verifica o arquivo com ffprobe.
 * Diferente de canal_dark_criar_pacote_video, que só cria texto (roteiro/cenas/checklist).
 */
import { renderVideo } from '../../video/videoRenderer.js';

export default {
  name: 'video_renderizar',
  description:
    'Cria um VÍDEO MP4 REAL (slides + narração em voz local Piper + legendas .srt), 100% offline, e VERIFICA o arquivo gerado (vídeo+áudio+duração). ' +
    'Use quando o usuário pedir um vídeo explicativo/tutorial. Você escreve as cenas (titulo, texto de narração, bullets curtos). ' +
    'Salva por padrão em ~/Pictures/Samuel/videos/<data>_<titulo>. Devolve o caminho REAL — cite somente esse caminho. ' +
    'Não é para vídeos com imagens de IA/atores; para pacote de roteiro use canal_dark_criar_pacote_video.',
  parameters: {
    type: 'object',
    properties: {
      titulo: { type: 'string', description: 'Título do vídeo (aparece no slide de abertura)' },
      subtitulo: { type: 'string', description: 'Subtítulo opcional da abertura' },
      cenas: {
        type: 'array',
        description: 'Cenas em ordem. Cada uma vira 1 slide + 1 trecho de narração (até 1200 caracteres de texto).',
        items: {
          type: 'object',
          properties: {
            titulo: { type: 'string', description: 'Título do slide' },
            texto: { type: 'string', description: 'Texto NARRADO (frases completas em português)' },
            bullets: { type: 'array', items: { type: 'string' }, description: 'Até 6 tópicos curtos exibidos no slide' },
          },
          required: ['titulo', 'texto'],
        },
      },
      voz: { type: 'string', enum: ['faber', 'cadu', 'jeff', 'edresson'], description: 'Voz Piper (padrão: a configurada)' },
      pasta_saida: { type: 'string', description: 'Opcional: pasta dentro do HOME. Nunca sobrescreve: se existir, cria sufixo _2, _3…' },
    },
    required: ['titulo', 'cenas'],
  },
  timeoutMs: (args) => 60_000 + (Array.isArray(args?.cenas) ? args.cenas.length : 8) * 40_000,

  async execute({ titulo, subtitulo, cenas, voz, pasta_saida } = {}) {
    if (!titulo || !cenas) return { sucesso: false, error: 'informe titulo e cenas' };
    try {
      return await renderVideo({ titulo, subtitulo, cenas, voz, saidaDir: pasta_saida });
    } catch (e) {
      // Falha honesta: nada de "criei" — o erro exato, para o modelo relatar.
      return { sucesso: false, verificado: false, error: e.message };
    }
  },
};

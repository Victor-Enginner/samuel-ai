/**
 * Tool: no_ai_slop_clean
 * Remove padrões de "AI slop" do texto
 * 
 * No-AI-Slop é uma ferramenta que remove 20+ padrões comuns de escrita genérica de IA
 * GitHub: https://github.com/petergyang/no-ai-slop
 * 
 * Requisitos:
 * - Nenhum (função local)
 * - Opcional: Configure NO_AI_SLOP_API_URL para usar a versão online
 */

import fetch from 'node-fetch';

// Lista de padrões de AI slop em português (baseado no projeto original)
const AI_SLOP_PATTERNS_PT = [
  // Frases introdutórias vagas
  /^Em um mundo em constante evolucao/,
  /^Na era digital em que vivemos/,
  /^Num cenário cada vez mais dinâmico/,
  /^No contexto atual/,
  /^Dado o panorama atual/,
  /^É indiscutível que/,
  /^Não há dúvidas de que/,
  /^É inegável que/,
  
  // Frases de transição genéricas
  /Além disso, /g,
  /Por outro lado, /g,
  /Nesse sentido, /g,
  /Dessa forma, /g,
  /Deste modo, /g,
  /Portanto, /g,
  /Assim, /g,
  /Dado isso, /g,
  
  // Palavras e expressões pomposas
  /sinergia/g,
  /paradigma/g,
  /holístico/g,
  /disruptivo/g,
  /inovador/g,
  /revolucionário/g,
  /empowerment/g,
  /engajamento/g,
  /excelência/g,
  /diferencial competitivo/g,
  
  // Frases de conclusão genéricas
  /Em resumo, /g,
  /Em síntese, /g,
  /Em conclusão, /g,
  /Portanto, podemos concluir que/g,
  /Assim, é possível afirmar que/g,
  /Dessa manera, /g,
  /Dessa forma, conclui-se que/g,
  
  // Expressões excessivamente formais
  /É importante ressaltar que/g,
  /Vale a pena destacar que/g,
  /É fundamental destacar que/g,
  /Não se pode esquecer que/g,
  /É preciso levantar a questão/g,
  
  // Clichês de negócios
  /fora da curva/g,
  /pensar outside the box/g,
  /caixa de ferramentas/g,
  /na ponta dos dedos/g,
  /na palma da mão/g,
  /a novo normal/g,
  
  // Uso excessivo de adjetivos
  /muito importante/g,
  /extremamente crucial/g,
  /absolutamente essencial/g,
  /completamente necessário/g,
  /totalmente fundamental/g,
];

// Lista de padrões em inglês (do projeto original)
const AI_SLOP_PATTERNS_EN = [
  /^In today's fast-paced world/,
  /^In the digital age/,
  /^In the current landscape/,
  /^It is undeniable that/,
  /^There is no doubt that/,
  /^Moreover, /g,
  /^Furthermore, /g,
  /^Additionally, /g,
  /^On the other hand, /g,
  /^In this sense, /g,
  /^In this regard, /g,
  /^synergy/g,
  /^paradigm/g,
  /^holistic/g,
  /^disruptive/g,
  /^innovative/g,
  /^revolutionary/g,
  /^empowerment/g,
  /^engagement/g,
  /^excellence/g,
  /In summary, /g,
  /In conclusion, /g,
  /It is important to note that/g,
  /It is worth highlighting that/g,
];

/**
 * Detecta o idioma do texto
 */
function detectLanguage(text) {
  const ptWords = ['o', 'a', 'de', 'que', 'e', 'do', 'da', 'em', 'um', 'para', 'com'];
  const enWords = ['the', 'and', 'of', 'to', 'in', 'a', 'is', 'it', 'that', 'for'];
  
  const textLower = text.toLowerCase();
  const ptCount = ptWords.filter(word => textLower.includes(` ${word} `)).length;
  const enCount = enWords.filter(word => textLower.includes(` ${word} `)).length;
  
  return ptCount > enCount ? 'pt' : 'en';
}

/**
 * Remove AI slop do texto
 */
function cleanTextLocal(text, language = 'auto') {
  if (language === 'auto') {
    language = detectLanguage(text);
  }
  
  const patterns = language === 'pt' ? AI_SLOP_PATTERNS_PT : AI_SLOP_PATTERNS_EN;
  let cleanedText = text;
  
  for (const pattern of patterns) {
    cleanedText = cleanedText.replace(pattern, (match) => {
      // Manter pontuação básica
      if (match.match(/^[A-Z][^\s]*$/)) {
        return match;
      }
      return '';
    });
  }
  
  // Limpar múltiplos espaços
  cleanedText = cleanedText.replace(/\s+/g, ' ').trim();
  
  // Limpar linhas vazio excessivas
  cleanedText = cleanedText.replace(/\n{3,}/g, '\n\n');
  
  // Limpar pontos seguidos
  cleanedText = cleanedText.replace(/\.{2,}/g, '.');
  
  return cleanedText;
}

/**
 * Chama a API do No-AI-Slop (se configurado)
 */
async function cleanTextAPI(text, language = 'en') {
  const apiUrl = process.env.NO_AI_SLOP_API_URL;
  
  if (!apiUrl) {
    return cleanTextLocal(text, language);
  }
  
  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SamuelAI/1.0',
      },
      body: JSON.stringify({
        text,
        language,
      }),
    });
    
    if (!response.ok) {
      throw new Error(`API returned ${response.status}`);
    }
    
    const data = await response.json();
    return data.cleaned_text || text;
    
  } catch (err) {
    console.warn(`Falha ao chamar No-AI-Slop API, usando limpeza local: ${err.message}`);
    return cleanTextLocal(text, language);
  }
}

export default {
  name: 'no_ai_slop_clean',
  description: 'Remove 20+ padrões de "AI slop" (escrita genérica de IA) de um texto, mantendo a voz pessoal.',
  parameters: {
    type: 'object',
    properties: {
      text: {
        type: 'string',
        description: 'Texto a ser limpo',
        required: true,
      },
      language: {
        type: 'string',
        description: 'Idioma do texto (auto, pt, en)',
        enum: ['auto', 'pt', 'en'],
        default: 'auto',
      },
      aggressiveness: {
        type: 'string',
        description: 'Nível de limpeza',
        enum: ['light', 'medium', 'aggressive'],
        default: 'medium',
      },
    },
    required: ['text'],
  },

  async execute({ text, language = 'auto', aggressiveness = 'medium' }) {
    if (!text || text.trim() === '') {
      return {
        error: 'Nenhum texto fornecido para limpeza.',
      };
    }

    try {
      const cleanedText = await cleanTextAPI(text, language);
      
      // Aplicar limpeza adicional com base na agressividade
      let finalText = cleanedText;
      
      if (aggressiveness === 'aggressive') {
        // Remover mais padrões
        finalText = finalText
          .replace(/[Ee]m um mundo/g, '')
          .replace(/[Nn]ão há dúvidas/g, '')
          .replace(/[Éé] importante/g, '')
          .replace(/[Vv]ale a pena/g, '');
      }
      
      // Contar mudanças
      const originalLines = text.split('\n').length;
      const cleanedLines = finalText.split('\n').length;
      const originalWords = text.split(/\s+/).length;
      const cleanedWords = finalText.split(/\s+/).length;
      
      const removedWords = originalWords - cleanedWords;
      const removedLines = originalLines - cleanedLines;

      return {
        success: true,
        original_text: text,
        cleaned_text: finalText,
        statistics: {
          original_chars: text.length,
          cleaned_chars: finalText.length,
          chars_removed: text.length - finalText.length,
          original_words: originalWords,
          cleaned_words: cleanedWords,
          words_removed: removedWords,
          original_lines: originalLines,
          cleaned_lines: cleanedLines,
          lines_removed: removedLines,
        },
        message: removedWords > 0 
          ? `Texto limpo! Removidos aproximadamente ${removedWords} palavras de AI slop.`
          : 'Texto já está limpo ou sem padrões identificados.',
      };

    } catch (err) {
      return {
        error: `Não foi possível limpar o texto: ${err.message}`,
        original_text: text,
        cleaned_text: text,
      };
    }
  },
};

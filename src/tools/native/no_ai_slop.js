/**
 * Tool: no_ai_slop
 * Remove "AI slop" de textos
 * 
 * no-ai-slop identifica e remove 20+ padrões de conteúdo gerado por IA
 * que soam robóticos, genéricos ou não-naturais
 * Site: https://github.com/petergyang/no-ai-slop
 * 
 * Requisitos:
 * - Python 3.8+
 * - pip install no-ai-slop
 * - Ou use via API (se disponível)
 */

import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import fetch from 'node-fetch';

const execAsync = promisify(exec);

export default {
  name: 'no_ai_slop',
  description: 'Identifica e remove 20+ padrões de "AI slop" de textos, tornando-os mais naturais e humanos. Analisa conteúdo e sugere melhorias ou limpa automaticamente.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'Ação a ser executada',
        enum: [
          'analyze',           // Analisa texto e identifica AI slop
          'clean',             // Remove AI slop automaticamente
          'suggest',           // Sugere melhorias
          'check_file',        // Analisa arquivo
          'clean_file',        // Limpa arquivo
          'install',           // Instala a ferramenta localmente
        ],
        required: true,
      },
      
      // Parâmetros de texto
      text: {
        type: 'string',
        description: 'Texto a ser analisado ou limpo',
      },
      
      // Parâmetros de arquivo
      file_path: {
        type: 'string',
        description: 'Caminho do arquivo a ser processado',
      },
      
      // Configurações
      aggressiveness: {
        type: 'number',
        description: 'Nível de agressividade na limpeza (0-10)',
        default: 5,
        minimum: 0,
        maximum: 10,
      },
      preserve_formatting: {
        type: 'boolean',
        description: 'Preservar formatação (markdown, HTML, etc.)',
        default: true,
      },
      
      // Opções
      show_diff: {
        type: 'boolean',
        description: 'Mostrar diferenças entre original e limpo',
        default: false,
      },
      patterns_only: {
        type: 'boolean',
        description: 'Retornar apenas os padrões encontrados',
        default: false,
      },
      
      // Output
      output_path: {
        type: 'string',
        description: 'Caminho para salvar o resultado',
      },
    },
    required: ['action'],
  },

  async execute(params) {
    const { action } = params;

    try {
      switch (action) {
        case 'analyze':
          return await analyzeText(params);

        case 'clean':
          return await cleanText(params);

        case 'suggest':
          return await suggestImprovements(params);

        case 'check_file':
          return await checkFile(params);

        case 'clean_file':
          return await cleanFile(params);

        case 'install':
          return await installNoAISlop();

        default:
          return { error: `Ação desconhecida: ${action}` };
      }
    } catch (err) {
      return {
        error: `Não foi possível executar ação no no-ai-slop: ${err.message}`,
        action,
        instructions: '1. Instale localmente: action: "install"
2. Ou use via Python: pip install no-ai-slop
3. Chame via CLI: no-ai-slop --help',
      };
    }
  },
};

/**
 * Analisa texto e identifica AI slop
 */
async function analyzeText(params) {
  const { text, aggressiveness = 5, patterns_only = false } = params;

  if (!text) {
    return {
      error: 'text é obrigatório para action: "analyze"',
    };
  }

  // Verificar se está instalado localmente
  try {
    const pythonResult = await runPythonAnalysis(text, 'analyze', aggressiveness);
    return pythonResult;
  } catch (pythonErr) {
    // Se Python não funcionar, usar implementação nativa
    return nativeAnalyze(text, aggressiveness, patterns_only);
  }
}

/**
 * Remove AI slop automaticamente
 */
async function cleanText(params) {
  const { text, aggressiveness = 5, preserve_formatting = true, show_diff = false } = params;

  if (!text) {
    return {
      error: 'text é obrigatório para action: "clean"',
    };
  }

  try {
    const pythonResult = await runPythonAnalysis(text, 'clean', aggressiveness, preserve_formatting, show_diff);
    return pythonResult;
  } catch (pythonErr) {
    return nativeClean(text, aggressiveness, preserve_formatting, show_diff);
  }
}

/**
 * Sugere melhorias
 */
async function suggestImprovements(params) {
  const { text, aggressiveness = 5 } = params;

  if (!text) {
    return {
      error: 'text é obrigatório para action: "suggest"',
    };
  }

  try {
    const pythonResult = await runPythonAnalysis(text, 'suggest', aggressiveness);
    return pythonResult;
  } catch (pythonErr) {
    return nativeSuggest(text, aggressiveness);
  }
}

/**
 * Analisa arquivo
 */
async function checkFile(params) {
  const { file_path, aggressiveness = 5, patterns_only = false } = params;

  if (!file_path) {
    return {
      error: 'file_path é obrigatório para action: "check_file"',
    };
  }

  try {
    const content = readFileSync(file_path, 'utf8');
    return await analyzeText({ text: content, aggressiveness, patterns_only });
  } catch (err) {
    return {
      error: `Não foi possível ler o arquivo: ${err.message}`,
    };
  }
}

/**
 * Limpa arquivo
 */
async function cleanFile(params) {
  const { file_path, output_path, aggressiveness = 5, preserve_formatting = true, show_diff = false } = params;

  if (!file_path) {
    return {
      error: 'file_path é obrigatório para action: "clean_file"',
    };
  }

  try {
    const content = readFileSync(file_path, 'utf8');
    const result = await cleanText({ text: content, aggressiveness, preserve_formatting, show_diff });

    if (result.cleaned_text && output_path) {
      const outputDir = join(process.cwd(), output_path).replace(/\\[^\\]*$/, '');
      if (!existsSync(outputDir)) {
        mkdirSync(outputDir, { recursive: true });
      }
      writeFileSync(output_path, result.cleaned_text, 'utf8');
      result.saved_to = output_path;
    }

    return result;
  } catch (err) {
    return {
      error: `Não foi possível processar o arquivo: ${err.message}`,
    };
  }
}

/**
 * Instala o no-ai-slop localmente
 */
async function installNoAISlop() {
  const installPath = join(process.cwd(), 'external/no-ai-slop');

  // Verificar se já está instalado
  if (existsSync(join(installPath, 'no_ai_slop.py')) || existsSync(join(installPath, 'setup.py'))) {
    return {
      success: true,
      message: 'no-ai-slop já está instalado!',
      path: installPath,
      instructions: 'Use as actions: "analyze", "clean", "suggest", "check_file", "clean_file"',
    };
  }

  // Criar diretório
  if (!existsSync(installPath)) {
    mkdirSync(installPath, { recursive: true });
  }

  // Clonar repositório
  const cloneResult = await execAsync('git clone https://github.com/petergyang/no-ai-slop.git .', {
    cwd: installPath,
    encoding: 'utf8',
  });

  if (cloneResult.stderr && !cloneResult.stderr.includes('already exists')) {
    throw new Error(`Falha ao clonar repositório: ${cloneResult.stderr}`);
  }

  // Instalar dependências
  const installResult = await execAsync('pip install -e .', {
    cwd: installPath,
    encoding: 'utf8',
  });

  if (installResult.stderr && !installResult.stderr.includes('Successfully')) {
    console.warn('Aviso durante instalação:', installResult.stderr);
  }

  return {
    success: true,
    message: 'no-ai-slop instalado com sucesso!',
    path: installPath,
    next_steps: [
      '1. Use action: "analyze" para identificar AI slop',
      '2. Use action: "clean" para remover AI slop automaticamente',
      '3. Use action: "suggest" para obter sugestões de melhoria',
    ],
  };
}

/**
 * Executa análise via Python
 */
async function runPythonAnalysis(text, action, aggressiveness = 5, preserve_formatting = true, show_diff = false) {
  const installPath = join(process.cwd(), 'external/no-ai-slop');
  const scriptPath = join(installPath, 'no_ai_slop.py');

  if (!existsSync(scriptPath)) {
    throw new Error('no-ai-slop não está instalado');
  }

  // Criar arquivo temporário
  const tempFile = join(process.cwd(), 'temp', `no_ai_slop_${Date.now()}.txt`);
  if (!existsSync(join(process.cwd(), 'temp'))) {
    mkdirSync(join(process.cwd(), 'temp'), { recursive: true });
  }
  writeFileSync(tempFile, text, 'utf8');

  const args = [
    scriptPath,
    tempFile,
    '--action', action,
    '--aggressiveness', aggressiveness.toString(),
  ];

  if (preserve_formatting) {
    args.push('--preserve-formatting');
  }

  if (show_diff) {
    args.push('--diff');
  }

  const result = await execAsync(`python ${args.join(' ')}`, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 10, // 10MB
  });

  // Limpar arquivo temporário
  try {
    const { unlinkSync } = await import('fs');
    unlinkSync(tempFile);
  } catch (e) {
    // Ignorar erro ao limpar
  }

  if (result.stderr && !result.stderr.includes('INFO')) {
    throw new Error(result.stderr);
  }

  try {
    return JSON.parse(result.stdout);
  } catch (e) {
    return {
      success: true,
      raw_output: result.stdout,
    };
  }
}

// ============= Implementação Nativa (fallback) =============

/**
 * Padrões conhecidos de AI slop
 */
const AI_SLOP_PATTERNS = [
  // Padrões genéricos
  { name: 'in the digital age', regex: /in the digital age/gi, category: 'cliché' },
  { name: 'in conclusion', regex: /in conclusion/gi, category: 'formal' },
  { name: 'it is important to note', regex: /it is important to note/gi, category: 'wordy' },
  { name: 'in this article', regex: /in this (article|post|piece|blog)/gi, category: 'meta' },
  { name: 'we will explore', regex: /we will explore/gi, category: 'passive' },
  
  // Padrões de IA
  { name: 'as an AI', regex: /as an? (AI|artificial intelligence|language model)/gi, category: 'ai_reference' },
  { name: 'I am an AI', regex: /I am (an? AI|a language model|an artificial intelligence)/gi, category: 'ai_reference' },
  { name: 'without the ability', regex: /without the ability to/gi, category: 'wordy' },
  
  // Padrões de filler
  { name: 'filler phrases', regex: /(it is worth noting that|it is interesting to observe that|one might argue that)/gi, category: 'filler' },
  { name: 'the fact that', regex: /the fact that/gi, category: 'wordy' },
  { name: 'in order to', regex: /in order to/gi, category: 'wordy' },
  
  // Padrões de lista
  { name: 'a list of', regex: /a list of/gi, category: 'passive' },
  { name: 'some of the', regex: /some of the/gi, category: 'vague' },
  
  // Padrões de transição
  { name: 'furthermore', regex: /\bfurthermore\b/gi, category: 'formal' },
  { name: 'moreover', regex: /\bmoreover\b/gi, category: 'formal' },
  { name: 'in addition', regex: /in addition/gi, category: 'formal' },
  
  // Padrões de superlativos
  { name: 'one of the most', regex: /one of the most/gi, category: 'hyperbole' },
  { name: 'ultimate guide', regex: /ultimate guide/gi, category: 'hyperbole' },
  
  // Padrões de chamadas para ação
  { name: 'you may be wondering', regex: /you may be wondering/gi, category: 'fake_engagement' },
  { name: 'you might be asking', regex: /you might be asking/gi, category: 'fake_engagement' },
  
  // Padrões de indefinite articles
  { name: 'a number of', regex: /a number of/gi, category: 'wordy' },
  { name: 'in the world', regex: /in the world/gi, category: 'cliché' },
];

/**
 * Analisa texto nativamente
 */
function nativeAnalyze(text, aggressiveness = 5, patterns_only = false) {
  const matches = [];
  const threshold = Math.max(0, 10 - aggressiveness);

  for (const pattern of AI_SLOP_PATTERNS) {
    const match = text.match(pattern.regex);
    if (match) {
      const count = match.length;
      if (count > threshold) {
        matches.push({
          pattern: pattern.name,
          category: pattern.category,
          count,
          examples: match.slice(0, 3),
        });
      }
    }
  }

  if (patterns_only) {
    return {
      success: true,
      patterns_found: matches,
      total_patterns: matches.length,
    };
  }

  return {
    success: true,
    patterns_found: matches,
    total_patterns: matches.length,
    has_ai_slop: matches.length > 0,
    message: matches.length > 0 
      ? `Encontrei ${matches.length} padrões de AI slop no texto`
      : 'Nenhum padrão de AI slop encontrado!',
    recommendation: matches.length > 5 
      ? 'Use action: "clean" para remover automaticamente'
      : 'O texto parece natural',
  };
}

/**
 * Limpa texto nativamente
 */
function nativeClean(text, aggressiveness = 5, preserve_formatting = true, show_diff = false) {
  let cleaned = text;
  const threshold = Math.max(1, 6 - aggressiveness);
  const replacements = [];

  // Padrões para remoção com substituições
  const replacementPatterns = [
    { regex: /in the digital age/gi, replacement: '', count: 0 },
    { regex: /it is important to note (that )?/gi, replacement: '', count: 0 },
    { regex: /in this (article|post|piece|blog),?/gi, replacement: '', count: 0 },
    { regex: /we will explore/gi, replacement: 'vamos explorar', count: 0 },
    { regex: /without the ability to/gi, replacement: 'sem poder ', count: 0 },
    { regex: /the fact that/gi, replacement: 'que', count: 0 },
    { regex: /in order to/gi, replacement: 'para', count: 0 },
    { regex: /a list of/gi, replacement: 'uma lista de', count: 0 },
    { regex: /some of the/gi, replacement: 'alguns dos', count: 0 },
    { regex: /\bfurthermore,?/gi, replacement: 'além disso', count: 0 },
    { regex: /\bmoreover,?/gi, replacement: 'além disso', count: 0 },
    { regex: /in addition,?/gi, replacement: 'além disso', count: 0 },
    { regex: /one of the most/gi, replacement: 'um dos', count: 0 },
    { regex: /you may be wondering/gi, replacement: 'você deve estar se perguntando', count: 0 },
    { regex: /a number of/gi, replacement: 'vários', count: 0 },
  ];

  // Contar ocorrências
  for (const pattern of replacementPatterns) {
    const match = cleaned.match(pattern.regex);
    if (match) {
      pattern.count = match.length;
    }
  }

  // Aplicar substituições apenas se exceder threshold
  for (const pattern of replacementPatterns) {
    if (pattern.count >= threshold) {
      const oldText = cleaned;
      cleaned = cleaned.replace(pattern.regex, pattern.replacement);
      if (show_diff && oldText !== cleaned) {
        replacements.push({
          pattern: pattern.regex.toString(),
          replacement: pattern.replacement,
          count: pattern.count,
        });
      }
    }
  }

  const result = {
    success: true,
    original_text: text,
    cleaned_text: cleaned,
    replacements,
    characters_removed: text.length - cleaned.length,
    improved: replacements.length > 0,
  };

  if (show_diff) {
    result.diff = generateDiff(text, cleaned, replacements);
  }

  return result;
}

/**
 * Sugere melhorias nativamente
 */
function nativeSuggest(text, aggressiveness = 5) {
  const analysis = nativeAnalyze(text, aggressiveness);
  const suggestions = [];

  for (const pattern of analysis.patterns_found) {
    let suggestion = '';
    
    switch (pattern.category) {
      case 'cliché':
        suggestion = `Evite clichês como "${pattern.pattern}". Seja mais específico.`;
        break;
      case 'formal':
        suggestion = `"${pattern.pattern}" soa muito formal. Tente usar linguagem mais natural.`;
        break;
      case 'wordy':
        suggestion = `"${pattern.pattern}" é verboso. Simplifique para melhorar a clareza.`;
        break;
      case 'ai_reference':
        suggestion = `Remova referências a IA como "${pattern.pattern}". Escreva na primeira pessoa.`;
        break;
      case 'passive':
        suggestion = `"${pattern.pattern}" é passivo. Use voz ativa para mais impacto.`;
        break;
      case 'vague':
        suggestion = `"${pattern.pattern}" é vago. Seja mais específico.`;
        break;
      case 'filler':
        suggestion = `"${pattern.pattern}" é preenchimento desnecessário. Remova.`;
        break;
      case 'hyperbole':
        suggestion = `"${pattern.pattern}" é hiperbólico. Seja mais modestamente objetivo.`;
        break;
      case 'fake_engagement':
        suggestion = `Evite falsas chamadas para engajamento como "${pattern.pattern}".`;
        break;
      default:
        suggestion = `Revise o uso de "${pattern.pattern}".`;
    }

    suggestions.push({
      pattern: pattern.pattern,
      category: pattern.category,
      suggestion,
      count: pattern.count,
    });
  }

  return {
    success: true,
    suggestions,
    total_suggestions: suggestions.length,
    message: suggestions.length > 0 
      ? `Encontrei ${suggestions.length} oportunidades de melhoria`
      : 'O texto está ótimo!',
  };
}

/**
 * Gera diff simples
 */
function generateDiff(original, cleaned, replacements) {
  const diff = [];
  
  for (const rep of replacements) {
    const oldMatch = original.match(rep.pattern);
    if (oldMatch) {
      diff.push({
        type: 'replacement',
        old: oldMatch[0],
        new: rep.replacement,
      });
    }
  }

  return diff;
}

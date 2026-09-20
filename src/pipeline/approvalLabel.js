/**
 * approvalLabel — descreve em português claro O QUE vai ser executado, para o pedido de autorização.
 * Antes: "⚠️ Ação sensível: python_skill. Posso executar?" — nome interno, sem dizer o quê (e com emoji).
 */
const SKILL_LABEL = {
  ram_usage: 'consultar o uso de memória RAM',
  cpu_usage: 'consultar o uso de CPU',
  disk_usage: 'consultar o uso de disco',
  list_processes: 'listar os processos em execução',
  check_dns: 'consultar a configuração de DNS',
  firewall_status: 'consultar o estado do firewall',
  network_connections: 'listar as conexões de rede',
  computer_control: 'controlar o mouse e o teclado',
  janela_fechar_todas: 'fechar janelas abertas',
  clipboard_paste: 'colar o conteúdo da área de transferência',
  port_scanner: 'escanear portas de rede',
  screenshot: 'capturar a tela',
  volume_controle: 'ajustar o volume',
};

const TOOL_LABEL = {
  codar: 'editar código de um projeto',
  file_io: 'operar em arquivos',
  gerar_imagem: 'gerar uma imagem',
  gerar_video: 'gerar um vídeo',
  hexstrike: 'executar uma varredura de segurança',
};

const FILE_ACTION = { read: 'ler', write: 'gravar', append: 'acrescentar a', copy: 'copiar', move: 'mover', delete: 'apagar', list: 'listar' };

/** @param {{ function?: { name?: string, arguments?: string } }} toolCall */
export function describeToolCall(toolCall) {
  const name = toolCall?.function?.name || 'ação';
  let args = {};
  try {
    args = JSON.parse(toolCall?.function?.arguments || '{}');
  } catch {
    args = {};
  }
  if (name === 'python_skill') return SKILL_LABEL[args.skill] || `executar a skill "${args.skill || 'desconhecida'}"`;
  if (name === 'file_io') {
    const verb = FILE_ACTION[args.action] || 'operar em';
    return `${verb} o arquivo ${args.path || args.dest || '(caminho não informado)'}`;
  }
  if (name === 'codar') return `editar código em ${args.pasta || 'a pasta atual'}`;
  return TOOL_LABEL[name] || name;
}

export function approvalRequestMessage(labels) {
  return `Autorização necessária para ${labels.join('; ')}. Diga "sim" para executar ou "não" para cancelar.`;
}

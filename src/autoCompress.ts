/**
 * Decide o que o hook troca na saída de cada ferramenta. Função pura: o hook e o diagnóstico usam a mesma
 * regra, então a economia medida no histórico é a que acontece de verdade.
 */
import { groupMatches } from './searchCompressor.js';
import { compressTerminal } from './terminalCompressor.js';

const MIN_LOSSY_CHARS = 4000;
const MIN_LOSSY_SAVING = 0.2;
const MIN_GROUP_SAVING_CHARS = 200;

export interface ToolResponse {
  stdout?: string;
  stderr?: string;
  content?: unknown;
  mode?: string;
  isImage?: boolean;
  persistedOutputPath?: string;
}

export interface AutoResult {
  /** Só os campos trocados da resposta. */
  changes: { stdout?: string; stderr?: string; content?: string };
  before: number;
  after: number;
  /** Texto original a guardar; ausente quando nada se perdeu. */
  original?: string;
}

function compressShell(command: string, response: ToolResponse): AutoResult | null {
  if (response.isImage) return null;
  // Saída enorme: o Claude Code já guardou em arquivo e mostra só uma prévia. Aqui ela chega cortada.
  if (response.persistedOutputPath) return null;
  // O agente está consultando um original guardado: precisa vir inteiro.
  if (/\.compress-token[\\/]outputs/.test(command)) return null;

  const stdout = response.stdout ?? '';
  const stderr = response.stderr ?? '';
  const original = stdout && stderr ? `${stdout}\n--- stderr ---\n${stderr}` : stdout + stderr;
  const before = original.length;

  if (before >= MIN_LOSSY_CHARS) {
    const changes = { stdout: groupMatches(compressTerminal(stdout)), stderr: compressTerminal(stderr) };
    const after = changes.stdout.length + changes.stderr.length;
    const grouped = groupMatches(stdout).length + stderr.length;
    // O aviso e a cópia só compensam se a parte com perda render por si.
    if (after <= before * (1 - MIN_LOSSY_SAVING) && after <= grouped * (1 - MIN_LOSSY_SAVING)) return { changes, before, after, original };
  }
  const grouped = groupMatches(stdout);
  if (stdout.length - grouped.length < MIN_GROUP_SAVING_CHARS) return null;
  return { changes: { stdout: grouped }, before, after: grouped.length + stderr.length };
}

function compressGrep(response: ToolResponse): AutoResult | null {
  if (response.mode !== 'content' || typeof response.content !== 'string') return null;
  const content = groupMatches(response.content);
  const before = response.content.length;
  return before - content.length < MIN_GROUP_SAVING_CHARS ? null : { changes: { content }, before, after: content.length };
}

export function autoCompress(tool: string, command: string, response: ToolResponse): AutoResult | null {
  if (tool === 'Bash' || tool === 'PowerShell') return compressShell(command, response);
  if (tool === 'Grep') return compressGrep(response);
  return null;
}

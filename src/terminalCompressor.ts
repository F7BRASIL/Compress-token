/**
 * Compressão automática de saída de terminal.
 *
 * Roda sem ninguém pedir, então é mais conservadora que `compress_context`: só junta linhas idênticas
 * (ignorando o horário) e só corta o meio de textos que são claramente log. Código, listas e ids passam intactos.
 */
import { TIME_PATTERNS, collapseDuplicateLines } from './compressor.js';
import { t } from './language.js';

const MAX_LOG_LINES = 300;
const HEAD_LINES = 40;
const TAIL_LINES = 120;

// Cores, movimento de cursor (CSI) e títulos de janela (OSC).
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const IMPORTANT =
  /err(?:or|o)\b|errors\b|fail|falh|warn|aviso|exception|fatal|panic|critical|crític|timeout|timed out|denied|refused|recusad|negad|" [45]\d\d\b/i;

// Horário no começo da linha (ou no formato do nginx), com ou sem prefixo de processo (pm2, docker compose).
// Horário seguido de separador de coluna é tabela ou CSV, não log.
const LOG_LINE = /^(?:[\w|.-]+\s+\|\s+)?(?:\S+ \S+ \S+ (?=\[))?[[(]?<T>(?!\s*[,;|\t])/;

function withoutTime(line: string): string {
  let out = line;
  for (const re of TIME_PATTERNS) out = out.replace(re, '<T>');
  return out;
}

/** Chave de repetição. Linha que é só data/hora é dado (ex.: coluna de consulta), não mensagem repetida. */
function repeatKey(line: string): string {
  const key = withoutTime(line);
  return /\p{L}/u.test(key.replaceAll('<T>', '')) ? key : line;
}

function isLogLine(line: string): boolean {
  return repeatKey(line) !== line && LOG_LINE.test(withoutTime(line));
}

/** Barra de progresso reescreve a mesma linha com \r; só o último estado com texto visível importa. */
function lastProgressState(line: string): string {
  if (!line.includes('\r')) return line;
  return line.split('\r').filter((part) => /[^\s\p{Cc}]/u.test(part)).at(-1) ?? '';
}

/** Corta o meio de um log longo, mantendo início, fim e as linhas de problema com suas continuações. */
function omitMiddle(lines: string[]): string[] {
  if (lines.length <= MAX_LOG_LINES) return lines;
  const timed = lines.map(isLogLine);
  const filled = lines.filter((l) => l.trim()).length;
  if (timed.filter(Boolean).length < filled / 2) return lines;

  const out: string[] = [];
  let omitted = 0;
  let keeping = false;
  const flush = () => {
    if (omitted) out.push(`[... ${omitted} ${t('linhas omitidas, nenhuma com erro ou aviso detectado', 'lines omitted, none with a detected error or warning')}]`);
    omitted = 0;
  };
  lines.forEach((line, i) => {
    // Linha sem horário (ex.: stack trace) acompanha a linha de log anterior.
    keeping = IMPORTANT.test(line) || (keeping && !timed[i]);
    if (i < HEAD_LINES || i >= lines.length - TAIL_LINES || keeping) {
      flush();
      out.push(line);
    } else {
      omitted++;
    }
  });
  return out;
}

export function compressTerminal(text: string): string {
  const clean = text.replace(ANSI, '').split('\n').map(lastProgressState).join('\n');
  return omitMiddle(collapseDuplicateLines(clean, repeatKey).split('\n')).join('\n');
}

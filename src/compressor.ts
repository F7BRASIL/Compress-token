// Strip ANSI color/escape codes
function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*[mGKHF]/g, '');
}

// Partes variáveis de uma linha de log (horário, ids, números) — ignoradas ao comparar repetições.
export const TIME_PATTERNS: RegExp[] = [
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, // ISO / 2026-12-11 10:00:01
  /\d{2}\/[A-Za-z]{3}\/\d{4}:\d{2}:\d{2}:\d{2}(?: [+-]\d{4})?/g, // nginx 10/Dec/2026:02:59:13 +0000
  /\b[A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2}\b/g, // syslog Dec 11 10:00:01
  /\b\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}(?::\d{2})?\b/g, // 11/12/2026 10:00:01
  /\b\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, // 10:00:01.123
];
const ID_PATTERNS: RegExp[] = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, // uuid
  /\b(?:0x)?[0-9a-f]{12,}\b/gi, // hashes/hex longos
  /\b\d+(?:\.\d+)?(?:ms|s|kb|mb|gb|b|%)\b/gi, // durações, tamanhos, percentuais
  /\b\d{4,}\b/g, // números longos (ids, contadores) — curtos ficam: status HTTP 200 x 500 não pode virar igual
];

/** Primeiro horário da linha (para mostrar o intervalo de um bloco repetido). */
function firstTime(line: string): string | null {
  for (const re of TIME_PATTERNS) {
    re.lastIndex = 0;
    const m = re.exec(line);
    if (m) return m[0];
  }
  return null;
}

/** Forma "normalizada" da linha: sem horários, ids e números — duas linhas iguais aqui são a mesma mensagem. */
export function normalizeLogLine(line: string): string {
  let out = line;
  for (const re of TIME_PATTERNS) out = out.replace(re, '<T>');
  for (const re of ID_PATTERNS) out = out.replace(re, '<N>');
  return out.replace(/\s+/g, ' ').trim();
}

function repeatNote(count: number, lines: string[], lastLine: string): string {
  const a = firstTime(lines[0] ?? '');
  const b = firstTime(lastLine);
  const span = a && b && a !== b ? `: ${a} → ${b}` : '';
  return `[x${count} repetições${span}]`;
}

// Junta repetições consecutivas — linha igual OU igual a menos de horário/ids/números — e blocos repetidos
// de até 4 linhas (ex.: ping/pong alternado). Mostra a 1ª ocorrência e o intervalo de horário.
export function collapseDuplicateLines(text: string, keyOf: (line: string) => string = normalizeLogLine): string {
  const lines = text.split('\n');
  const norm = lines.map(keyOf);
  const result: string[] = [];
  let i = 0;
  while (i < lines.length) {
    let best = { period: 1, count: 1 };
    for (let period = 1; period <= 4; period++) {
      if (i + period > lines.length) break;
      if (period > 1 && norm.slice(i, i + period).every((x) => x === norm[i])) continue; // já coberto pelo período 1
      let count = 1;
      while (i + (count + 1) * period <= lines.length) {
        let same = true;
        for (let k = 0; k < period; k++) {
          if (norm[i + count * period + k] !== norm[i + k]) {
            same = false;
            break;
          }
        }
        if (!same) break;
        count++;
      }
      // Mais linhas economizadas ganha; empate fica com o período menor.
      if (count >= 3 && (count - 1) * period > (best.count - 1) * best.period) best = { period, count };
    }
    if (best.count >= 3) {
      const block = lines.slice(i, i + best.period);
      result.push(...block);
      const last = lines[i + best.count * best.period - 1] ?? '';
      const note = repeatNote(best.count, block, last);
      result.push(best.period === 1 ? note : note.replace('repetições', `repetições do bloco de ${best.period} linhas`));
      i += best.count * best.period;
    } else {
      result.push(lines[i]);
      i += 1;
    }
  }
  return result.join('\n');
}

// Remove excessive blank lines (more than 1 consecutive)
function removeExcessiveBlankLines(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n');
}

// Remove trailing whitespace from each line
function trimLines(text: string): string {
  return text
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n');
}

// User-Agent completo de navegador (≈110 chars por linha de nginx) → forma curta "Chrome/158 Win".
export function shortenUserAgents(text: string): string {
  return text.replace(/Mozilla\/5\.0 \(([^)]*)\)[^"\n]*?(?="|\n|$)/g, (ua, platform: string) => {
    const os = /Windows/.test(platform) ? 'Win' : /Android/.test(platform) ? 'Android' : /iPhone|iPad/.test(platform) ? 'iOS' : /Mac OS/.test(platform) ? 'Mac' : /Linux/.test(platform) ? 'Linux' : 'other';
    const m = /(Edg|OPR|SamsungBrowser|Firefox|Chrome|CriOS|Version)\/(\d+)/.exec(ua);
    const bot = /bot|crawler|spider|HeadlessChrome/i.exec(ua);
    const name = bot ? bot[0] : m ? (m[1] === 'Version' ? 'Safari' : m[1]) + '/' + m[2] : 'browser';
    return name + ' ' + os;
  });
}

export function compressLog(text: string): string {
  let result = shortenUserAgents(stripAnsi(text));
  result = collapseDuplicateLines(result);
  result = removeExcessiveBlankLines(result);
  result = trimLines(result);
  return result.trim();
}

// Remove block comments (/* ... */) and line comments (//) that are standalone lines
// Preserves inline comments on code lines to avoid breaking syntax
function removeStandaloneComments(text: string): string {
  // Remove block comments
  let result = text.replace(/\/\*[\s\S]*?\*\//g, '');
  // Remove standalone comment lines (line starts with optional whitespace then //)
  result = result
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
  return result;
}

export function minifyCode(text: string): string {
  let result = removeStandaloneComments(text);
  result = removeExcessiveBlankLines(result);
  result = trimLines(result);
  return result.trim();
}

// Remove redundant connectives from prose
const REDUNDANT_CONNECTIVES = [
  /\b(basicamente|literalmente|obviamente|claramente|certamente|simplesmente|apenas|somente)\b\s*/gi,
  /\b(como mencionado anteriormente|como dito antes|conforme descrito acima)\b[,.]?\s*/gi,
  /\b(em outras palavras|ou seja|isto é|quer dizer)\b[,]?\s*/gi,
  /\b(a fim de que|com o objetivo de|com a finalidade de)\b\s*/gi,
  /\b(it should be noted that|please note that|note that)\b[,:]?\s*/gi,
];

export function compressText(text: string): string {
  let result = text;
  for (const pattern of REDUNDANT_CONNECTIVES) {
    result = result.replace(pattern, '');
  }
  result = removeExcessiveBlankLines(result);
  result = trimLines(result);
  return result.trim();
}

export type ContentType = 'log' | 'code' | 'text' | 'auto';

function detectContentType(text: string): 'log' | 'code' | 'text' {
  // Detect ANSI or typical log patterns
  // eslint-disable-next-line no-control-regex
  if (
    /\x1b\[/.test(text) ||
    /^\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/m.test(text) ||
    /\[\d{2}\/[A-Za-z]{3}\/\d{4}:\d{2}:\d{2}:\d{2}/.test(text) ||
    /^[A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2}/m.test(text) ||
    /^\s*\[?(INFO|WARN|WARNING|ERROR|DEBUG|TRACE|FATAL)\]?\b/m.test(text)
  )
    return 'log';
  // Detect code by presence of common syntax patterns
  if (
    /^\s*(import|export|function|class|const|let|var|def |public |private |async )/m.test(text) ||
    /[{};]\s*$/.test(text)
  )
    return 'code';
  return 'text';
}

export function compress(text: string, type: ContentType = 'auto'): string {
  const resolved = type === 'auto' ? detectContentType(text) : type;
  if (resolved === 'log') return compressLog(text);
  if (resolved === 'code') return minifyCode(text);
  return compressText(text);
}

/**
 * Resultados de busca repetem o caminho do arquivo em cada linha (`src/a.ts:12:texto`).
 * Aqui o caminho aparece uma vez, em uma linha `▸ src/a.ts`, seguido de `12:texto`. Nada se perde.
 */
const MATCH = /^((?:[A-Za-z]:[\\/])?[^\s:]+):\d+:/;

/** Arquivo de uma linha `caminho:número:`; null quando parece endereço, horário ou texto. */
function matchedFile(line: string): string | null {
  const file = MATCH.exec(line)?.[1];
  if (!file || /^[\d.]+$/.test(file)) return null;
  return /[\\/]/.test(file) || /\.[A-Za-z]\w{0,7}$/.test(file) ? file : null;
}

/** Arquivo de uma linha de contexto `caminho-número-`; só vale para arquivo que também teve ocorrência. */
function contextFile(line: string, known: Set<string>): string | null {
  for (const m of line.matchAll(/-\d+-/g)) {
    const file = line.slice(0, m.index);
    if (known.has(file)) return file;
  }
  return null;
}

export function groupMatches(text: string): string {
  const lines = text.split('\n');
  const matches = lines.map(matchedFile);
  const known = new Set(matches.filter((f): f is string => f !== null));
  if (!known.size) return text;
  const files = lines.map((line, i) => matches[i] ?? contextFile(line, known));

  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const file = files[i];
    let end = i + 1;
    let count = 1;
    while (file && end < lines.length) {
      if (files[end] === file) {
        count++;
        end++;
      } else if (lines[end] === '--' && files[end + 1] === file) {
        end++; // separador do grep entre trechos do mesmo arquivo
      } else break;
    }
    const saves = file !== null && count * (file.length + 1) > file.length + 3;
    // Linha solta que comece como `12:` logo depois pareceria parte do grupo.
    const ambiguous = end < lines.length && files[end] === null && /^\d+[:-]/.test(lines[end]);
    if (file !== null && count > 1 && saves && !ambiguous) {
      out.push(`▸ ${file}`);
      for (let k = i; k < end; k++) out.push(files[k] === file ? lines[k].slice(file.length + 1) : lines[k]);
    } else {
      out.push(...lines.slice(i, end));
    }
    i = end;
  }
  return out.join('\n');
}

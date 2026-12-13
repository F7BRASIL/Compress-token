/**
 * Outline de um arquivo: as linhas que mostram a estrutura, com o número de cada uma.
 *
 * 1. Declarações reconhecidas (funções, classes, métodos, títulos) e blocos do nível principal.
 * 2. Onde sobra um trecho longo sem nada, entram os blocos mais externos dele, e assim por diante.
 *    Isso cobre rotas, tratadores, funções gigantes, CSS e JSON sem depender da linguagem.
 * 3. Se ainda assim faltar boa parte do arquivo, o outline avisa quais trechos não aparecem.
 */
import { extname } from 'path';
import { t } from './language.js';

const LONG_GAP = 60; // trecho sem símbolos que vale abrir
const BLIND_GAP = 100; // trecho sem símbolos que conta como não mostrado
const MIN_TOP_LEVEL_BODY = 5;
const MIN_INNER_BODY = 3;
const MAX_LINE_CHARS = 160;
const MAX_SHARE = 0.2; // blocos internos só entram até o outline chegar a 20% do arquivo
const MIN_BUDGET_CHARS = 4000;

const DECLARATION = [
  /^#{1,6}\s/, // títulos Markdown
  /^(export\s+)?(default\s+)?(async\s+)?function\b/,
  /^(export\s+)?(const|let|var)\s+[\w$]+\s*=\s*(async\s+)?(\(|function\b)/,
  /^(export\s+)?(default\s+)?(abstract\s+)?class\s+\w+/,
  /^(export\s+)?(interface|enum|namespace)\s+\w+/,
  /^(export\s+)?type\s+\w+.*=/,
  /^(async\s+)?def\s+\w+/,
];
const MODIFIED_METHOD = /^\s*(public|private|protected|static|async)(\s+(public|private|protected|static|async))*\s+\w+\s*\(/;
const PLAIN_METHOD = /^\s+(?!(?:if|for|while|switch|catch|with|return|else|function)\b)(?:(?:get|set)\s+)?[*#]?[\w$]+\s*\([^;]*\)\s*(?::[^={]+)?\{\s*$/;
const HTML_LANDMARK = /^<(main|section|form|nav|header|footer|script|style|template|dialog|h[1-6])\b/i;
const COMMENT = /^(\/\/|\/\*|\*|#|<!--)/;
const HTML_EXT = new Set(['.html', '.htm', '.vue', '.svelte']);

export interface Outline {
  text: string;
  /** false quando o outline deixa de fora a maior parte do arquivo. */
  complete: boolean;
}

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Para cada linha que abre um bloco, quantas linhas há dentro dele; 0 nas demais. */
function blockSizes(lines: string[], isPython: boolean): number[] {
  const sizes = new Array<number>(lines.length).fill(0);
  const open: { line: number; indent: number }[] = [];
  const closeDownTo = (indent: number, at: number) => {
    while (open.length && open[open.length - 1].indent >= indent) {
      const block = open.pop()!;
      sizes[block.line] = at - block.line - 1;
    }
  };
  lines.forEach((line, i) => {
    const text = line.trim();
    if (!text) return;
    const indent = indentOf(line);
    closeDownTo(indent, i);
    if (!COMMENT.test(text) && (/[{([]$/.test(text) || (isPython && text.endsWith(':')))) open.push({ line: i, indent });
  });
  closeDownTo(0, lines.length);
  return sizes;
}

export function buildOutline(content: string, filePath: string): Outline {
  const lines = content.split('\n').map((l) => l.trimEnd());
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const ext = extname(filePath).toLowerCase();
  const isHtml = HTML_EXT.has(ext);
  const sizes = blockSizes(lines, ext === '.py');

  const isSymbol = (line: string, i: number): boolean => {
    const text = line.trimStart();
    return (
      DECLARATION.some((re) => re.test(text)) ||
      MODIFIED_METHOD.test(line) ||
      PLAIN_METHOD.test(line) ||
      (isHtml && HTML_LANDMARK.test(text)) ||
      (sizes[i] >= MIN_TOP_LEVEL_BODY && indentOf(line) === 0 && /\w/.test(text))
    );
  };
  const shown = new Set<number>();
  lines.forEach((line, i) => {
    if (isSymbol(line, i)) shown.add(i);
  });

  const render = (i: number): string => {
    const line = lines[i];
    return `${i + 1}: ${line.length > MAX_LINE_CHARS ? line.slice(0, MAX_LINE_CHARS) + '…' : line}`;
  };
  let budget = Math.max(MIN_BUDGET_CHARS, content.length * MAX_SHARE);
  for (const i of shown) budget -= render(i).length + 1;

  /** Trechos [início, fim) sem símbolos, com mais de `min` linhas. */
  const gaps = (from: number, to: number, marks: number[], min: number): [number, number][] => {
    const edges = [from - 1, ...marks, to];
    return edges.slice(1).flatMap((end, k): [number, number][] => (end - edges[k] - 1 > min ? [[edges[k] + 1, end]] : []));
  };
  const sorted = () => [...shown].sort((a, b) => a - b);

  // Abre primeiro os maiores trechos, para o limite de tamanho valer onde faz mais falta.
  const pending = gaps(0, lines.length, sorted(), LONG_GAP);
  while (pending.length) {
    pending.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
    const [from, to] = pending.pop()!;
    let indent = Infinity;
    let inner: number[] = [];
    for (let i = from; i < to; i++) {
      if (sizes[i] < MIN_INNER_BODY || !/\w/.test(lines[i])) continue;
      const d = indentOf(lines[i]);
      if (d < indent) {
        indent = d;
        inner = [];
      }
      if (d === indent) inner.push(i);
    }
    const cost = inner.reduce((sum, i) => sum + render(i).length + 1, 0);
    if (!inner.length || cost > budget) continue;
    budget -= cost;
    for (const i of inner) shown.add(i);
    pending.push(...gaps(from, to, inner, LONG_GAP));
  }

  const symbols = sorted();
  if (!symbols.length) {
    return { text: t(`[OUTLINE vazio — arquivo com ${lines.length} linhas sem símbolos estruturais detectados]`, `[Empty OUTLINE — ${lines.length}-line file with no structure detected]`), complete: false };
  }
  const header = `[OUTLINE — ${symbols.length} ${t('símbolos de', 'symbols from')} ${lines.length} ${t('linhas', 'lines')}]`;
  const blind = gaps(0, lines.length, symbols, BLIND_GAP);
  const hidden = blind.reduce((sum, [a, b]) => sum + b - a, 0);
  const complete = hidden <= lines.length / 2;
  const parts = [header, ...symbols.map(render)];
  if (!complete) {
    const largest = [...blind].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, 5);
    const ranges = largest.sort((a, b) => a[0] - b[0]).map(([a, b]) => `${a + 1}–${b}`);
    parts.splice(1, 0, t(
      `[Outline parcial: ${hidden} linhas sem estrutura visível. Maiores trechos: ${ranges.join(', ')}. Leia-os com slice se precisar.]`,
      `[Partial outline: ${hidden} lines with no visible structure. Largest sections: ${ranges.join(', ')}. Read them with slice if needed.]`,
    ));
  }
  return { text: parts.join('\n'), complete };
}

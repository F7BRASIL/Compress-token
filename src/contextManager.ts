import { createHash } from 'crypto';
import { readFileSync, statSync, existsSync } from 'fs';
import { compress } from './compressor.js';
import { estimateTokens } from './metrics.js';
import { buildOutline } from './outline.js';
import { t } from './language.js';

interface CacheEntry {
  hash: string;
  readAt: number;
  lineCount: number;
}

const fileCache = new Map<string, CacheEntry>();

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function readFile(filePath: string): string {
  if (!existsSync(filePath)) throw new Error(t(`Arquivo não encontrado: ${filePath}`, `File not found: ${filePath}`));
  return readFileSync(filePath, 'utf-8');
}

function countLines(content: string): number {
  return content.split('\n').length;
}

export type ReadMode = 'full' | 'outline' | 'slice';

export interface ReadResult {
  content: string;
  fromCache: boolean;
  savedTokens: number;
  mode: ReadMode;
}

export function smartRead(
  filePath: string,
  mode: ReadMode = 'full',
  startLine?: number,
  endLine?: number
): ReadResult {
  const raw = readFile(filePath);
  const hash = hashContent(raw);
  const lineCount = countLines(raw);
  const cached = fileCache.get(filePath);

  if (cached && cached.hash === hash && mode === 'full') {
    const originalTokens = estimateTokens(raw);
    fileCache.set(filePath, { hash, readAt: Date.now(), lineCount });
    const msg = t(
      `[Arquivo sem alterações desde a última leitura — economia de ${originalTokens} tokens]`,
      `[File unchanged since the last read — ${originalTokens} tokens saved]`,
    );
    return { content: msg, fromCache: true, savedTokens: originalTokens, mode };
  }

  if (mode === 'outline') {
    const { text, complete } = buildOutline(raw, filePath);
    // Outline que esconde a maior parte do arquivo obriga a ler o resto: não é economia.
    const savedTokens = complete ? Math.max(0, estimateTokens(raw) - estimateTokens(text)) : 0;
    return { content: text, fromCache: false, savedTokens, mode };
  }

  if (mode === 'slice') {
    const lines = raw.split(/\r?\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    const start = Math.max(1, startLine ?? 1);
    const end = Math.min(lines.length, endLine ?? lines.length);
    if (start > end) {
      return { content: t(
        `[Nada a mostrar: pedido ${start}–${endLine ?? 'fim'}, mas o arquivo tem ${lines.length} linhas]`,
        `[Nothing to show: asked for ${start}–${endLine ?? 'end'}, but the file has ${lines.length} lines]`,
      ), fromCache: false, savedTokens: 0, mode };
    }
    // Trecho exato: quem pede um pedaço confia no texto e nos números de linha.
    const slice = lines.slice(start - 1, end).map((line, i) => `${start + i}\t${line}`).join('\n');
    const savedTokens = Math.max(0, estimateTokens(raw) - estimateTokens(slice));
    return { content: `[${t('Linhas', 'Lines')} ${start}–${end} ${t('de', 'of')} ${lines.length}]\n${slice}`, fromCache: false, savedTokens, mode };
  }

  // full mode — compress the content
  // Só a leitura completa entra no cache: outline e slice não entregam o arquivo inteiro.
  fileCache.set(filePath, { hash, readAt: Date.now(), lineCount });
  const compressed = compress(raw, 'auto');
  const savedTokens = Math.max(0, estimateTokens(raw) - estimateTokens(compressed));
  const exact = compressed === raw.replaceAll('\r\n', '\n').trim();
  const note = exact ? '' : t(
    '[Versão comprimida: comentários, espaços ou repetições podem ter saído. Para o texto exato, use slice.]\n',
    '[Compressed version: comments, spacing or repetition may be gone. For the exact text, use slice.]\n',
  );
  return { content: note + compressed, fromCache: false, savedTokens, mode };
}

export function clearCache(): void {
  fileCache.clear();
}

export function getCacheSize(): number {
  return fileCache.size;
}

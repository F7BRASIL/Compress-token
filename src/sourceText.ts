import { readFileSync } from 'fs';
import { t } from './language.js';

/** Lê um arquivo de texto em UTF-8 ou UTF-16 (padrão do PowerShell antigo), sem a marca do início. */
export function readText(filePath: string): string {
  const raw = readFileSync(filePath);
  const text = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf-8');
  return text.replace(/^\ufeff/, '');
}

/** Conteúdo de uma ferramenta que aceita arquivo ou texto. Pelo arquivo, só o resultado entra na conversa. */
export function sourceText(input: { text?: string; filePath?: string }): string {
  if (input.filePath) return readText(input.filePath);
  if (input.text !== undefined) return input.text;
  throw new Error(t('informe filePath (recomendado) ou text', 'provide filePath (recommended) or text'));
}

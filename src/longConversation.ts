/**
 * Avisa quando a conversa fica grande. Cada chamada relê a conversa inteira, então o tamanho dela pesa mais
 * que qualquer saída isolada. O aviso aparece só para o usuário, não entra no contexto do agente.
 */
import { closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { t } from './language.js';

/** Tamanho recomendado para resumir a conversa. */
export const COMPACT_AT = 200_000;
const REPEAT_EVERY = 100_000;
const TAIL_BYTES = 2 * 1024 * 1024;
const MAX_SESSIONS = 50;
const STATE_FILE = join(homedir(), '.compress-token', 'avisos.json');

interface Row {
  type?: string;
  isSidechain?: boolean;
  message?: { model?: string; usage?: Record<string, number | undefined> };
}

function readTail(file: string): string {
  const fd = openSync(file, 'r');
  try {
    const { size } = fstatSync(fd);
    const buffer = Buffer.alloc(Math.min(size, TAIL_BYTES));
    readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString('utf-8');
  } finally {
    closeSync(fd);
  }
}

/** Tokens de entrada da última chamada da conversa principal. */
export function currentContext(transcript: string): number {
  for (const line of readTail(transcript).split('\n').reverse()) {
    if (!line.includes('"usage"')) continue;
    try {
      const row = JSON.parse(line) as Row;
      const usage = row.message?.usage;
      if (row.type !== 'assistant' || row.isSidechain || !usage || row.message?.model === '<synthetic>') continue;
      const size = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
      // Linha com usage zerado (chamada de ferramenta sem contagem) não é o tamanho da conversa:
      // parar nela faria o aviso de conversa longa nunca disparar.
      if (size === 0) continue;
      return size;
    } catch {
      /* linha cortada no começo do trecho ou ainda sendo gravada */
    }
  }
  return 0;
}

function loadLevels(): [string, number][] {
  try {
    const saved = JSON.parse(readFileSync(STATE_FILE, 'utf-8')) as unknown;
    return Array.isArray(saved) ? (saved as [string, number][]) : [];
  } catch {
    return [];
  }
}

/** Texto do aviso, ou null se a conversa está curta ou já foi avisada neste tamanho. */
export function longConversationNotice(session: string, transcript: string): string | null {
  const context = currentContext(transcript);
  const level = context < COMPACT_AT ? 0 : 1 + Math.floor((context - COMPACT_AT) / REPEAT_EVERY);
  const levels = new Map(loadLevels());
  const known = levels.get(session) ?? 0;
  if (level === known) return null;

  levels.delete(session);
  if (level) levels.set(session, level);
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify([...levels].slice(-MAX_SESSIONS)));
  if (level < known) return null;
  const size = Math.round(context / 1000);
  return t(
    `compress-token: esta conversa ficou longa (${size} mil tokens), e tudo é relido a cada resposta. ` +
      'Assunto novo: /clear. Mesmo assunto: /compact. Para resumir sempre sozinho: /autocompact 200k.',
    `compress-token: this conversation is long (${size}k tokens), and all of it is read again on every reply. ` +
      'New subject: /clear. Same subject: /compact. To always summarize automatically: /autocompact 200k.',
  );
}

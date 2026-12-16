/**
 * Avisa antes de continuar uma conversa grande cujo cache já expirou: a próxima mensagem pagaria o histórico
 * inteiro de novo. A mensagem é segurada uma vez, sem chamar o modelo. Quem prefere abre uma conversa nova e
 * escreve "retomar": o resumo vem do histórico em disco, guardado por pasta de projeto e por um dia.
 */
import { createHash } from 'crypto';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { t } from './language.js';

/** Abaixo disso, uma conversa nova (que também paga a abertura) economiza pouco. */
const MIN_CONTEXT = 110_000;
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 50;
const TAIL_BYTES = 2 * 1024 * 1024;
const DIR = join(homedir(), '.compress-token');
const STATE_FILE = join(DIR, 'frias.json');
const RESUME_DIR = join(DIR, 'retomada');

interface Row {
  type?: string;
  subtype?: string;
  timestamp?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  message?: {
    id?: string;
    model?: string;
    content?: string | { type?: string; text?: string; name?: string; input?: { file_path?: string } }[];
    usage?: {
      input_tokens?: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
    };
  };
}

export interface PromptPayload {
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  prompt?: string;
}

function parse(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const row = JSON.parse(line) as Row;
      if (row && !row.isSidechain) rows.push(row);
    } catch {
      /* linha cortada ou ainda sendo gravada */
    }
  }
  return rows;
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

/** Última chamada ao modelo e por quanto tempo o cache dela dura. null se não dá para saber ou se houve resumo depois. */
function lastCall(rows: Row[]) {
  let last: { id: string; context: number; at: number } | null = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (!last && row.type === 'system' && row.subtype === 'compact_boundary') return null;
    const usage = row.message?.usage;
    if (row.type !== 'assistant' || !usage || row.message?.model === '<synthetic>') continue;
    const context = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    if (!context) continue;
    last ??= { id: row.message?.id ?? row.timestamp ?? '', context, at: Date.parse(row.timestamp ?? '') };
    if (usage.cache_creation?.ephemeral_1h_input_tokens) return { ...last, ttl: 60 * 60_000 };
    if (usage.cache_creation?.ephemeral_5m_input_tokens) return { ...last, ttl: 5 * 60_000 };
  }
  return null;
}

const resumeFile = (cwd: string) => join(RESUME_DIR, `${createHash('sha256').update(cwd).digest('hex').slice(0, 16)}.md`);

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)} […]` : text);

function summary(rows: Row[], transcript: string, prompt: string): string {
  const messages: { who: 'user' | 'assistant'; text: string }[] = [];
  const files = new Set<string>();
  for (const row of rows) {
    if ((row.type !== 'user' && row.type !== 'assistant') || row.isMeta) continue;
    const content = row.message?.content;
    const blocks = Array.isArray(content) ? content : [{ type: 'text', text: content }];
    for (const b of blocks) if (b.type === 'tool_use' && /^(Edit|Write)$/.test(b.name ?? '') && b.input?.file_path) files.add(b.input.file_path);
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n').trim();
    if (text && !(row.type === 'user' && text.startsWith('<'))) messages.push({ who: row.type, text });
  }
  const label = { user: t('Usuário', 'User'), assistant: t('Agente', 'Agent') };
  return [
    t('O usuário está retomando nesta conversa nova um trabalho começado em outra. Abaixo, o essencial dela, extraído pelo compress-token.',
      'The user is picking up, in this new conversation, work started in another one. Below are the essentials, extracted by compress-token.'),
    `${t('Histórico completo, se faltar detalhe (procure nele, não leia inteiro)', 'Full history, if a detail is missing (search it, do not read it whole)')}: ${transcript}`,
    '', t('## Primeiro pedido', '## First request'), cut(messages.find((m) => m.who === 'user')?.text ?? '-', 1500),
    '', t('## Últimas trocas', '## Latest exchanges'), ...messages.slice(-8).map((m, i, all) => `${label[m.who]}: ${cut(m.text, i === all.length - 1 ? 4000 : 1200)}`),
    '', t('## Arquivos alterados', '## Changed files'), [...files].slice(-30).join('\n') || '-',
    '', t('## Mensagem que o usuário ia enviar (atenda agora)', '## Message the user was about to send (act on it now)'), prompt,
  ].join('\n');
}

function loadWarned(): [string, string][] {
  try {
    const saved = JSON.parse(readFileSync(STATE_FILE, 'utf-8')) as unknown;
    return Array.isArray(saved) ? (saved as [string, string][]) : [];
  } catch {
    return [];
  }
}

function dropExpired(): void {
  if (!existsSync(RESUME_DIR)) return;
  for (const name of readdirSync(RESUME_DIR)) {
    const file = join(RESUME_DIR, name);
    if (Date.now() - statSync(file).mtimeMs > KEEP_MS) unlinkSync(file);
  }
}

function resume(payload: PromptPayload, cwd: string): object | null {
  dropExpired();
  const file = resumeFile(cwd);
  if (!existsSync(file)) return null;
  const path = payload.transcript_path;
  if (path && existsSync(path) && parse(readTail(path)).some((r) => r.type === 'assistant')) return null;
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: readFileSync(file, 'utf-8') } };
}

export function coldConversation(payload: PromptPayload): object | null {
  if (/^(off|0|false)$/i.test(process.env.COMPRESS_TOKEN_COLD ?? '')) return null;
  // Scripts e `claude -p` não têm ninguém para responder ao aviso.
  if (process.env.CLAUDE_CODE_ENTRYPOINT?.startsWith('sdk-')) return null;
  const prompt = payload.prompt?.trim();
  const { session_id: session, transcript_path: path, cwd = '' } = payload;
  if (!prompt || /^[/<]/.test(prompt) || !session) return null;

  const word = t('retomar', 'resume');
  if (prompt.replace(/[.!]$/, '').toLowerCase() === word) return resume(payload, cwd);

  if (!path || !existsSync(path)) return null;
  const last = lastCall(parse(readTail(path)));
  if (!last || last.context < MIN_CONTEXT || !(Date.now() - last.at > last.ttl)) return null;

  const warned = loadWarned();
  if (warned.some(([s, id]) => s === session && id === last.id)) return null;

  dropExpired();
  mkdirSync(RESUME_DIR, { recursive: true });
  writeFileSync(resumeFile(cwd), summary(parse(readFileSync(path, 'utf-8')), path, prompt), { mode: 0o600 });
  // Só segura a mensagem depois de conseguir anotar o aviso: sem a anotação, o reenvio seria segurado de novo.
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify([...warned.filter(([s]) => s !== session), [session, last.id]].slice(-MAX_SESSIONS)));

  const minutes = Math.round((Date.now() - last.at) / 60_000);
  const idle = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
  const k = Math.round(last.context / 1000);
  return {
    decision: 'block',
    reason: t(
      `⏸ compress-token: esta conversa ficou parada ${idle} e tem ${k} mil tokens. O cache expirou: continuar aqui paga tudo isso de novo.\n\n• Continuar mesmo assim: envie a mensagem de novo.\n• Gastar menos: abra uma conversa nova nesta pasta e escreva  retomar  (o resumo e a sua mensagem já estão salvos).\n\nSua mensagem: ${cut(prompt, 600)}`,
      `⏸ compress-token: this conversation sat idle for ${idle} and holds ${k}k tokens. The cache expired: continuing here pays for all of it again.\n\n• Continue anyway: send your message again.\n• Spend less: open a new conversation in this folder and type  resume  (the summary and your message are already saved).\n\nYour message: ${cut(prompt, 600)}`,
    ),
  };
}

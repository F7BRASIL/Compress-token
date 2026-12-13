/** Leitura do histórico local dos agentes. Só entrega números e nomes de ferramentas, nunca conteúdo. */
import { createReadStream, existsSync, readdirSync, statSync } from 'fs';
import { readFile } from 'fs/promises';
import { createInterface } from 'readline';
import { homedir } from 'os';
import { join } from 'path';
import { autoCompress, type ToolResponse } from './autoCompress.js';
import { t } from './language.js';

/** Uma chamada ao modelo, com os tokens informados pela API. */
export interface Call {
  source: string;
  session: string;
  /** Subagentes entram nos totais, mas não no tamanho da conversa. */
  isAgent: boolean;
  time: number;
  newInput: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface History {
  calls: Call[];
  /** Conversas que começaram antes do período: a primeira chamada vista não é a inicial. */
  startedBefore: Set<string>;
  /** Caracteres devolvidos por ferramenta, e escritos pelo modelo. */
  tools: Map<string, { uses: number; chars: number }>;
  written: Map<string, number>;
  compression: { outputs: number; chars: number };
}

interface Block {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  input?: { command?: string };
  tool_use_id?: string;
  content?: string | { text?: string }[];
}
interface ClaudeRow {
  type?: string;
  sessionId?: string;
  timestamp?: string;
  message?: { id?: string; model?: string; content?: Block[] | string; usage?: Record<string, number | undefined> };
  toolUseResult?: ToolResponse;
}
interface CodexRow {
  timestamp?: string;
  payload?: {
    type?: string;
    info?: { total_token_usage?: { total_tokens?: number }; last_token_usage?: Record<string, number | undefined> } | null;
  };
}

export const claudeDir = (): string => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
export const codexDir = (): string => join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions');

/** Arquivos de log a partir de uma data. Cada cliente usa uma extensão; o Cline usa `.messages.json`. */
function logFiles(dir: string, since: number, suffix = '.jsonl'): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return logFiles(file, since, suffix);
    return entry.name.endsWith(suffix) && statSync(file).mtimeMs >= since ? [file] : [];
  });
}

async function* rows<T>(file: string): AsyncGenerator<T> {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    try {
      yield JSON.parse(line) as T;
    } catch {
      /* linha ainda sendo gravada */
    }
  }
}

/** Nome para exibir: ferramentas de conectores são somadas por conector. */
function toolLabel(name: string): string {
  const mcp = /^mcp__(.+?)__/.exec(name);
  return mcp ? `MCP ${mcp[1]}` : name;
}

async function readClaude(history: History, since: number): Promise<void> {
  const calls = new Map<string, Call>();
  const uses = new Map<string, { name: string; command: string }>();
  const results = new Set<string>();
  const texts = new Set<string>();
  const write = (name: string, chars: number) => history.written.set(name, (history.written.get(name) ?? 0) + chars);

  const readAssistant = (row: ClaudeRow, isAgent: boolean, time: number) => {
    const { id, usage, content, model } = row.message ?? {};
    if (!id || !usage || model === '<synthetic>') return;
    const output = usage.output_tokens ?? 0;
    const known = calls.get(id);
    // A resposta é gravada em partes, e a última traz a contagem final.
    if (known) known.output = Math.max(known.output, output);
    else {
      calls.set(id, {
        source: 'Claude Code',
        session: row.sessionId ?? '',
        isAgent,
        time,
        newInput: usage.input_tokens ?? 0,
        cacheWrite: usage.cache_creation_input_tokens ?? 0,
        cacheRead: usage.cache_read_input_tokens ?? 0,
        output,
      });
    }
    for (const block of Array.isArray(content) ? content : []) {
      if (block.type === 'text' && block.text) {
        const key = `${id}:${block.text}`;
        if (!texts.has(key)) write(t('Respostas em texto', 'Text replies'), block.text.length);
        texts.add(key);
      } else if (block.type === 'tool_use' && block.id && !uses.has(block.id)) {
        const name = block.name ?? '?';
        uses.set(block.id, { name, command: block.input?.command ?? '' });
        write(toolLabel(name), JSON.stringify(block.input ?? {}).length);
      }
    }
  };

  const readResults = (row: ClaudeRow) => {
    for (const block of Array.isArray(row.message?.content) ? row.message.content : []) {
      const id = block.tool_use_id;
      if (block.type !== 'tool_result' || !id || results.has(id)) continue;
      results.add(id);
      const use = uses.get(id);
      const text = typeof block.content === 'string' ? block.content : (block.content ?? []).map((c) => c.text ?? '').join('');
      const label = use ? toolLabel(use.name) : t('outras', 'other');
      const total = history.tools.get(label) ?? { uses: 0, chars: 0 };
      history.tools.set(label, { uses: total.uses + 1, chars: total.chars + text.length });
      if (!use || !row.toolUseResult || typeof row.toolUseResult !== 'object' || text.startsWith('[compress-token')) continue;
      const smaller = autoCompress(use.name, use.command, row.toolUseResult);
      if (!smaller) continue;
      history.compression.outputs++;
      history.compression.chars += smaller.before - smaller.after;
    }
  };

  for (const file of logFiles(claudeDir(), since)) {
    const isAgent = /[\\/]subagents[\\/]/.test(file);
    for await (const row of rows<ClaudeRow>(file)) {
      const time = row.timestamp ? Date.parse(row.timestamp) : since;
      if (time < since) {
        if (row.type === 'assistant' && row.sessionId) history.startedBefore.add(row.sessionId);
      } else if (row.type === 'assistant') readAssistant(row, isAgent, time);
      else if (row.type === 'user') readResults(row);
    }
  }
  history.calls.push(...calls.values());
}

async function readCodex(history: History, since: number): Promise<void> {
  for (const file of logFiles(codexDir(), since)) {
    let lastTotal = 0;
    for await (const row of rows<CodexRow>(file)) {
      const info = row.payload?.type === 'token_count' ? row.payload.info : null;
      const total = info?.total_token_usage?.total_tokens ?? 0;
      const usage = info?.last_token_usage;
      // O mesmo aviso de uso pode ser gravado mais de uma vez; o total só muda quando há chamada nova.
      if (!usage || total === lastTotal) continue;
      lastTotal = total;
      const time = row.timestamp ? Date.parse(row.timestamp) : since;
      if (time < since) {
        history.startedBefore.add(file);
        continue;
      }
      const cacheRead = usage.cached_input_tokens ?? 0;
      const cacheWrite = usage.cache_write_input_tokens ?? 0;
      const newInput = Math.max(0, (usage.input_tokens ?? 0) - cacheRead - cacheWrite);
      history.calls.push({ source: 'Codex', session: file, isAgent: false, time, newInput, cacheWrite, cacheRead, output: usage.output_tokens ?? 0 });
    }
  }
}

export const clineDir = (): string => join(process.env.CLINE_DIR || join(homedir(), '.cline'), 'data', 'sessions');

interface ClineMessage {
  role?: string;
  ts?: number;
  metrics?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number };
}
interface ClineSession {
  sessionId?: string;
  messages?: ClineMessage[];
}

/** O Cline guarda uma sessão por pasta, em `<id>.messages.json`, com o uso em `metrics`. */
async function readCline(history: History, since: number): Promise<void> {
  for (const file of logFiles(clineDir(), since, '.messages.json')) {
    let session: ClineSession;
    try {
      session = JSON.parse((await readFile(file, 'utf-8')).replace(/^\uFEFF/, '')) as ClineSession;
    } catch {
      continue; // sessão quebrada não invalida o resto
    }
    const name = session.sessionId ?? file;
    for (const msg of session.messages ?? []) {
      const m = msg.metrics;
      if (!m || !m.inputTokens) continue;
      const time = msg.ts ?? since;
      if (time < since) {
        history.startedBefore.add(name);
        continue;
      }
      const cacheRead = m.cacheReadTokens ?? 0;
      const cacheWrite = m.cacheWriteTokens ?? 0;
      history.calls.push({
        source: 'Cline',
        session: name,
        isAgent: false,
        time,
        newInput: Math.max(0, m.inputTokens - cacheRead - cacheWrite),
        cacheWrite,
        cacheRead,
        output: m.outputTokens ?? 0,
      });
    }
  }
}

export async function readHistory(since: number): Promise<History> {
  const history: History = { calls: [], startedBefore: new Set(), tools: new Map(), written: new Map(), compression: { outputs: 0, chars: 0 } };
  await readClaude(history, since);
  await readCodex(history, since);
  await readCline(history, since);
  return history;
}

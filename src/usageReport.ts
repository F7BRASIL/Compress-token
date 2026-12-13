/**
 * Lê o histórico local do Claude Code e soma para onde vão os tokens. Nada sai da máquina, e o resultado
 * só tem totais e nomes de ferramentas: nunca texto de conversa, comando ou caminho.
 */
import { createReadStream, existsSync, readdirSync, statSync } from 'fs';
import { createInterface } from 'readline';
import { join } from 'path';
import { autoCompress, type ToolResponse } from './autoCompress.js';
import { COMPACT_AT } from './longConversation.js';

export interface UsageReport {
  dias: number;
  conversas: number;
  chamadas: number;
  /** Números informados pela API. */
  tokens: { novaEntrada: number; gravadaNoCache: number; relidaDoCache: number; saida: number };
  contextoMedio: number;
  contextoInicial: number;
  /** Estimativas (4 caracteres por token) do que as ferramentas devolveram. */
  ferramentas: { nome: string; usos: number; tokens: number }[];
  /** Estimativas do que o Claude escreveu, sem o raciocínio, que o histórico não guarda por inteiro. */
  escrita: { nome: string; tokens: number }[];
  /** Quanto a compressão automática tira dos resultados que ainda não passaram por ela. */
  compressToken: { saidas: number; tokens: number };
  /** Simulação: percentual de entrada a menos se a conversa fosse resumida ao passar do limite. */
  resumoAutomatico: { limite: number; reducao: number; vezes: number };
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
interface Row {
  type?: string;
  sessionId?: string;
  timestamp?: string;
  message?: { id?: string; model?: string; content?: Block[] | string; usage?: Record<string, number | undefined> };
  toolUseResult?: ToolResponse;
}

const toTokens = (chars: number): number => Math.round(chars / 4);

function median(values: number[]): number {
  return values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0;
}

/** Tamanho do resumo somado ao início da conversa. Nas compactações reais medidas, ficou perto disso. */
const SUMMARY_TOKENS = 20_000;

/** Refaz as conversas com resumo ao passar do limite, a partir do tamanho que cada chamada teve. */
function simulateCompaction(conversations: number[][], start: number): UsageReport['resumoAutomatico'] {
  let real = 0;
  let simulated = 0;
  let vezes = 0;
  for (const sizes of conversations) {
    let size = 0;
    let previous = 0;
    for (const actual of sizes) {
      // Se a conversa encolheu, ela foi resumida de verdade nesse ponto.
      size = actual < previous ? Math.min(size, actual) : size + actual - previous;
      if (size > COMPACT_AT) {
        vezes++;
        simulated += size; // a chamada que escreve o resumo
        size = Math.min(sizes[0], start) + SUMMARY_TOKENS;
      }
      simulated += size;
      real += actual;
      previous = actual;
    }
  }
  return { limite: COMPACT_AT, reducao: real ? Math.max(0, Math.round(100 * (1 - simulated / real))) : 0, vezes };
}

/** Nome para exibir: ferramentas de conectores são somadas por conector. */
function toolLabel(name: string): string {
  const mcp = /^mcp__(.+?)__/.exec(name);
  return mcp ? `conector ${mcp[1]}` : name;
}

function historyFiles(dir: string, since: number): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return historyFiles(file, since);
    return entry.name.endsWith('.jsonl') && statSync(file).mtimeMs >= since ? [file] : [];
  });
}

export async function buildUsageReport(projectsDir: string, dias: number, now = Date.now()): Promise<UsageReport> {
  const since = now - dias * 24 * 60 * 60 * 1000;
  const calls = new Map<string, { input: number; write: number; read: number; output: number }>();
  const sizes = new Map<string, number[]>();
  const sessions = new Set<string>();
  const startedBefore = new Set<string>();
  const uses = new Map<string, { name: string; command: string }>();
  const results = new Set<string>();
  const tools = new Map<string, { usos: number; chars: number }>();
  const written = new Map<string, number>();
  const textSeen = new Set<string>();
  const saved = { saidas: 0, chars: 0 };
  const write = (name: string, chars: number) => written.set(name, (written.get(name) ?? 0) + chars);

  const readAssistant = (row: Row, isAgent: boolean) => {
    const { id, usage, content, model } = row.message ?? {};
    if (!id || !usage || model === '<synthetic>') return;
    const call = {
      input: usage.input_tokens ?? 0,
      write: usage.cache_creation_input_tokens ?? 0,
      read: usage.cache_read_input_tokens ?? 0,
      output: usage.output_tokens ?? 0,
    };
    const known = calls.get(id);
    // A resposta é gravada em partes, e a última traz a contagem final.
    if (!known || call.output >= known.output) calls.set(id, call);
    const session = row.sessionId ?? '';
    sessions.add(session);
    if (!isAgent && !known) sizes.set(session, [...(sizes.get(session) ?? []), call.input + call.write + call.read]);
    for (const block of Array.isArray(content) ? content : []) {
      if (block.type === 'text' && block.text) {
        const key = `${id}:${block.text}`;
        if (!textSeen.has(key)) write('Respostas em texto', block.text.length);
        textSeen.add(key);
      } else if (block.type === 'tool_use' && block.id && !uses.has(block.id)) {
        const name = block.name ?? '?';
        uses.set(block.id, { name, command: block.input?.command ?? '' });
        write(toolLabel(name), JSON.stringify(block.input ?? {}).length);
      }
    }
  };

  const readResults = (row: Row) => {
    for (const block of Array.isArray(row.message?.content) ? row.message.content : []) {
      const id = block.tool_use_id;
      if (block.type !== 'tool_result' || !id || results.has(id)) continue;
      results.add(id);
      const use = uses.get(id);
      const text = typeof block.content === 'string' ? block.content : (block.content ?? []).map((c) => c.text ?? '').join('');
      const label = toolLabel(use?.name ?? 'outras');
      const total = tools.get(label) ?? { usos: 0, chars: 0 };
      tools.set(label, { usos: total.usos + 1, chars: total.chars + text.length });
      if (!use || !row.toolUseResult || typeof row.toolUseResult !== 'object' || text.startsWith('[compress-token')) continue;
      const smaller = autoCompress(use.name, use.command, row.toolUseResult);
      if (!smaller) continue;
      saved.saidas++;
      saved.chars += smaller.before - smaller.after;
    }
  };

  for (const file of historyFiles(projectsDir, since)) {
    const isAgent = /[\\/]subagents[\\/]/.test(file);
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      let row: Row;
      try {
        row = JSON.parse(line) as Row;
      } catch {
        continue; // linha ainda sendo gravada
      }
      if (row.timestamp && Date.parse(row.timestamp) < since) {
        if (row.type === 'assistant' && row.sessionId) startedBefore.add(row.sessionId);
        continue;
      }
      if (row.type === 'assistant') readAssistant(row, isAgent);
      else if (row.type === 'user') readResults(row);
    }
  }

  const tokens = { novaEntrada: 0, gravadaNoCache: 0, relidaDoCache: 0, saida: 0 };
  for (const c of calls.values()) {
    tokens.novaEntrada += c.input;
    tokens.gravadaNoCache += c.write;
    tokens.relidaDoCache += c.read;
    tokens.saida += c.output;
  }
  const input = tokens.novaEntrada + tokens.gravadaNoCache + tokens.relidaDoCache;
  const contextoInicial = median([...sizes].filter(([session]) => !startedBefore.has(session)).map(([, list]) => list[0]));
  return {
    dias,
    conversas: sessions.size,
    chamadas: calls.size,
    tokens,
    contextoMedio: calls.size ? Math.round(input / calls.size) : 0,
    contextoInicial,
    ferramentas: [...tools].map(([nome, t]) => ({ nome, usos: t.usos, tokens: toTokens(t.chars) })).sort((a, b) => b.tokens - a.tokens),
    escrita: [...written].map(([nome, chars]) => ({ nome, tokens: toTokens(chars) })).sort((a, b) => b.tokens - a.tokens),
    compressToken: { saidas: saved.saidas, tokens: toTokens(saved.chars) },
    resumoAutomatico: simulateCompaction([...sizes.values()], contextoInicial || Infinity),
  };
}

const LONG_CONTEXT = 100_000;
const HEAVY_START = 30_000;
const MIN_REDUCTION = 5;
const TOP = 6;

function short(n: number): string {
  const fmt = (v: number, digits: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });
  if (n >= 1e6) return `${fmt(n / 1e6, 1)} mi`;
  return n >= 1000 ? `${fmt(n / 1000, 0)} mil` : String(n);
}
function percent(part: number, total: number): string {
  return `${(total ? (100 * part) / total : 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function formatUsageReport(r: UsageReport): string {
  const { novaEntrada, gravadaNoCache, relidaDoCache, saida } = r.tokens;
  const total = novaEntrada + gravadaNoCache + relidaDoCache + saida;
  const row = (name: string, value: string, share = '') => `  ${name.padEnd(36)} ${value.padStart(9)} ${share.padStart(7)}`;
  const toolTokens = r.ferramentas.reduce((sum, t) => sum + t.tokens, 0);
  const writtenTokens = r.escrita.reduce((sum, t) => sum + t.tokens, 0);

  const tips: string[] = [];
  if (r.contextoMedio > LONG_CONTEXT) {
    tips.push(`Cada chamada relê ${short(r.contextoMedio)} tokens em média. Abra uma conversa nova para cada assunto ou use /compact.`);
  }
  const compact = r.resumoAutomatico;
  if (compact.reducao >= MIN_REDUCTION) {
    tips.push(
      `Digite /autocompact 200k para a conversa ser resumida sozinha nesse tamanho. Simulando com o seu histórico, a entrada cairia cerca de ${compact.reducao}%, com ${compact.vezes} resumos. Cada resumo pode perder detalhes.`,
    );
  }
  if (r.contextoInicial > HEAVY_START) {
    tips.push(`As conversas já começam com ${short(r.contextoInicial)} tokens. Desligue plugins, skills e conectores que você não usa (/plugin, /mcp); veja o peso com /context.`);
  }
  const readTokens = r.ferramentas.find((t) => t.nome === 'Read')?.tokens ?? 0;
  if (readTokens > toolTokens * 0.25) tips.push('Leitura de arquivos pesa bastante. Em arquivos grandes, peça o outline e leia só o trecho necessário.');
  if (!tips.length) tips.push('Nada fora do comum: seu uso já está enxuto.');

  return [
    `Compress-token: para onde vão seus tokens (últimos ${r.dias} dias)`,
    `${r.conversas} conversas, ${r.chamadas} chamadas. Tudo é lido só neste computador.`,
    '',
    'Entrada e saída, pelos números da API',
    row('Entrada: conversa relida do cache', short(relidaDoCache), percent(relidaDoCache, total)),
    row('Entrada: gravada no cache', short(gravadaNoCache), percent(gravadaNoCache, total)),
    row('Entrada: fora do cache', short(novaEntrada), percent(novaEntrada, total)),
    row('Saída: o que o Claude gera', short(saida), percent(saida, total)),
    '  É quantidade, não preço: a releitura do cache custa bem menos por token, e a saída, mais.',
    '',
    'O que as ferramentas devolvem (estimativa)',
    ...r.ferramentas.slice(0, TOP).map((t) => row(t.nome, short(t.tokens), percent(t.tokens, toolTokens))),
    '',
    'O que o Claude escreve, sem o raciocínio (estimativa)',
    ...r.escrita.slice(0, TOP).map((t) => row(t.nome, short(t.tokens), percent(t.tokens, writtenTokens))),
    '',
    'Compress-token nesse histórico',
    `  A compressão automática tira ${short(r.compressToken.tokens)} tokens, ${percent(r.compressToken.tokens, toolTokens)} do que as ferramentas devolvem,`,
    `  em ${r.compressToken.saidas} saídas. Não inclui as que já chegaram com o aviso de compressão nem o smart_read.`,
    '',
    'O que fazer',
    ...tips.map((tip, i) => `  ${i + 1}. ${tip}`),
    '',
  ].join('\n');
}

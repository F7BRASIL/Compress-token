/** Raio-X: para onde vão os tokens neste computador, e o que muda com o resumo automático da conversa. */
import { mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { parseArgs } from 'util';
import { autoCompactSince } from './autoCompactSetup.js';
import { claudeDir, codexDir, readHistory, type Call } from './history.js';
import { formatNumber, t } from './language.js';
import { COMPACT_AT } from './longConversation.js';
import { shareCard } from './shareCard.js';

export interface XrayReport {
  days: number;
  conversations: number;
  calls: number;
  /** Números informados pela API. */
  tokens: { newInput: number; cacheWrite: number; cacheRead: number; output: number };
  /** Parte do total que foi releitura da conversa, em %. */
  rereadPercent: number;
  averageContext: number;
  startContext: number;
  sources: { name: string; calls: number; tokens: number }[];
  /** Estimativas (4 caracteres por token), só do Claude Code. */
  tools: { name: string; uses: number; tokens: number }[];
  written: { name: string; tokens: number }[];
  /** Quanto a compressão automática tira dos resultados que ainda não passaram por ela. */
  compression: { outputs: number; tokens: number };
  /** Simulação no Claude Code: % de entrada a menos se a conversa fosse resumida ao passar do limite. */
  autoCompact: { limit: number; reduction: number; times: number };
  /** Contexto médio por chamada antes e depois de o compress-token ligar o resumo automático. */
  sinceAutoCompact: { date: string; before: number; after: number; change: number } | null;
}

/** Tamanho do resumo somado ao início da conversa. Nas compactações reais medidas, ficou perto disso. */
const SUMMARY_TOKENS = 20_000;
/** Com menos chamadas de cada lado, a comparação seria acaso. */
const MIN_CALLS_TO_COMPARE = 50;

const toTokens = (chars: number): number => Math.round(chars / 4);
const context = (c: Call): number => c.newInput + c.cacheWrite + c.cacheRead;
const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
const mean = (list: number[]): number => (list.length ? Math.round(sum(list) / list.length) : 0);
const median = (list: number[]): number => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);

/** Refaz as conversas com resumo ao passar do limite, a partir do tamanho que cada chamada teve. */
function simulateCompaction(conversations: number[][], start: number): XrayReport['autoCompact'] {
  let real = 0;
  let simulated = 0;
  let times = 0;
  for (const sizes of conversations) {
    let size = 0;
    let previous = 0;
    for (const actual of sizes) {
      // Se a conversa encolheu, ela foi resumida de verdade nesse ponto.
      size = actual < previous ? Math.min(size, actual) : size + actual - previous;
      if (size > COMPACT_AT) {
        times++;
        simulated += size; // a chamada que escreve o resumo
        size = Math.min(sizes[0], start) + SUMMARY_TOKENS;
      }
      simulated += size;
      real += actual;
      previous = actual;
    }
  }
  return { limit: COMPACT_AT, reduction: real ? Math.max(0, Math.round(100 * (1 - simulated / real))) : 0, times };
}

function compareSince(calls: Call[], since: number | null): XrayReport['sinceAutoCompact'] {
  if (!since) return null;
  const before = mean(calls.filter((c) => c.time < since).map(context));
  const after = mean(calls.filter((c) => c.time >= since).map(context));
  const newer = calls.filter((c) => c.time >= since).length;
  if (Math.min(newer, calls.length - newer) < MIN_CALLS_TO_COMPARE) return null;
  return { date: new Date(since).toISOString().slice(0, 10), before, after, change: Math.round(100 * (after / before - 1)) };
}

export async function buildXray(days: number, now = Date.now()): Promise<XrayReport> {
  const { calls, startedBefore, tools, written, compression } = await readHistory(now - days * 24 * 60 * 60 * 1000);
  const sizes = new Map<string, number[]>();
  for (const c of calls) {
    if (c.isAgent) continue;
    const list = sizes.get(c.session);
    if (list) list.push(context(c));
    else sizes.set(c.session, [context(c)]);
  }
  const claude = calls.filter((c) => c.source === 'Claude Code' && !c.isAgent);
  const claudeSessions = new Set(claude.map((c) => c.session));
  const startContext = median([...sizes].filter(([s]) => !startedBefore.has(s)).map(([, list]) => list[0]));

  const tokens = {
    newInput: sum(calls.map((c) => c.newInput)),
    cacheWrite: sum(calls.map((c) => c.cacheWrite)),
    cacheRead: sum(calls.map((c) => c.cacheRead)),
    output: sum(calls.map((c) => c.output)),
  };
  const total = sum(Object.values(tokens));
  return {
    days,
    conversations: new Set(calls.map((c) => c.session)).size,
    calls: calls.length,
    tokens,
    rereadPercent: total ? Math.round((1000 * tokens.cacheRead) / total) / 10 : 0,
    averageContext: mean(calls.map(context)),
    startContext,
    sources: [...new Set(calls.map((c) => c.source))].map((name) => {
      const own = calls.filter((c) => c.source === name);
      return { name, calls: own.length, tokens: sum(own.map((c) => context(c) + c.output)) };
    }),
    tools: [...tools].map(([name, v]) => ({ name, uses: v.uses, tokens: toTokens(v.chars) })).sort((a, b) => b.tokens - a.tokens),
    written: [...written].map(([name, chars]) => ({ name, tokens: toTokens(chars) })).sort((a, b) => b.tokens - a.tokens),
    compression: { outputs: compression.outputs, tokens: toTokens(compression.chars) },
    autoCompact: simulateCompaction([...sizes].filter(([s]) => claudeSessions.has(s)).map(([, list]) => list), startContext || Infinity),
    sinceAutoCompact: compareSince(claude, autoCompactSince()),
  };
}

const LONG_CONTEXT = 100_000;
const HEAVY_START = 30_000;
const MIN_REDUCTION = 5;
const TOP = 5;

export function short(n: number): string {
  const unit = (size: number, name: string, digits: number) => `${formatNumber(n / size, { maximumFractionDigits: digits })} ${name}`;
  if (n >= 1e9) return unit(1e9, t('bi', 'B'), 1);
  if (n >= 1e6) return unit(1e6, t('mi', 'M'), 1);
  return n >= 1000 ? unit(1000, t('mil', 'K'), 0) : String(n);
}
export const percent = (value: number): string => `${formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function tips(r: XrayReport): string[] {
  const list: string[] = [];
  const { reduction, times } = r.autoCompact;
  if (reduction >= MIN_REDUCTION && autoCompactSince() === null) {
    list.push(
      t(
        `Digite /autocompact 200k no Claude Code para a conversa ser resumida sozinha nesse tamanho (o plugin faz isso por você). Na simulação com o seu histórico, a entrada cairia cerca de ${reduction}%, com ${times} resumos. Cada resumo pode perder detalhes.`,
        `Type /autocompact 200k in Claude Code to summarize the conversation automatically at that size (the plugin does it for you). Simulated on your history, input would drop about ${reduction}%, with ${times} summaries. Each summary can lose detail.`,
      ),
    );
  }
  if (r.averageContext > LONG_CONTEXT) {
    list.push(
      t(
        `Cada resposta relê ${short(r.averageContext)} tokens em média. Abra uma conversa nova para cada assunto.`,
        `Each reply re-reads ${short(r.averageContext)} tokens on average. Start a new conversation for each subject.`,
      ),
    );
  }
  if (r.startContext > HEAVY_START) {
    list.push(
      t(
        `Suas conversas já começam com ${short(r.startContext)} tokens. Desligue plugins, skills e conectores que você não usa (/plugin, /mcp).`,
        `Your conversations already start with ${short(r.startContext)} tokens. Turn off plugins, skills and connectors you do not use (/plugin, /mcp).`,
      ),
    );
  }
  return list.length ? list : [t('Nada fora do comum: seu uso já está enxuto.', 'Nothing unusual: your usage is already lean.')];
}

export function formatXray(r: XrayReport): string {
  const { newInput, cacheWrite, cacheRead, output } = r.tokens;
  const total = newInput + cacheWrite + cacheRead + output;
  const share = (value: number, whole: number) => percent(whole ? (100 * value) / whole : 0);
  const row = (name: string, value: number, whole: number) => `  ${name.padEnd(36)} ${short(value).padStart(9)} ${share(value, whole).padStart(7)}`;
  const toolTokens = sum(r.tools.map((x) => x.tokens));
  const writtenTokens = sum(r.written.map((x) => x.tokens));
  const since = r.sinceAutoCompact;
  const change = since ? `${since.change > 0 ? '+' : ''}${since.change}%` : '';

  return [
    '',
    t(
      `  ${percent(r.rereadPercent)} dos seus tokens foram a mesma conversa sendo relida.`,
      `  ${percent(r.rereadPercent)} of your tokens were the same conversation being read again.`,
    ),
    '',
    t(
      `  ${r.conversations} conversas, ${formatNumber(r.calls)} chamadas em ${r.days} dias`,
      `  ${r.conversations} conversations, ${formatNumber(r.calls)} calls in ${r.days} days`,
    ) + ` · ${r.sources.map((s) => `${s.name} ${short(s.tokens)}`).join(' · ')}`,
    '',
    t('Entrada e saída, pelos números da API', 'Input and output, as reported by the API'),
    row(t('Entrada: conversa relida do cache', 'Input: conversation read from cache'), cacheRead, total),
    row(t('Entrada: gravada no cache', 'Input: written to cache'), cacheWrite, total),
    row(t('Entrada: fora do cache', 'Input: not cached'), newInput, total),
    row(t('Saída: o que o modelo gera', 'Output: what the model writes'), output, total),
    t(
      '  É quantidade, não preço: reler do cache custa bem menos por token, e a saída, mais.',
      '  This is volume, not price: cache reads cost much less per token, and output costs more.',
    ),
    '',
    ...(r.tools.length
      ? [
          t('O que as ferramentas devolvem no Claude Code (estimativa)', 'What tools return in Claude Code (estimate)'),
          ...r.tools.slice(0, TOP).map((x) => row(x.name, x.tokens, toolTokens)),
          '',
          t('O que o Claude escreve, sem o raciocínio (estimativa)', 'What Claude writes, without thinking (estimate)'),
          ...r.written.slice(0, TOP).map((x) => row(x.name, x.tokens, writtenTokens)),
          '',
        ]
      : []),
    'Compress-token',
    ...(since
      ? [
          t(
            `  Desde ${since.date}, com o resumo automático: de ${short(since.before)} para ${short(since.after)} tokens por chamada (${change}).`,
            `  Since ${since.date}, with automatic summaries: from ${short(since.before)} to ${short(since.after)} tokens per call (${change}).`,
          ),
        ]
      : []),
    t(
      `  A compressão automática tira ${short(r.compression.tokens)} tokens de ${r.compression.outputs} saídas (${share(r.compression.tokens, toolTokens)} do que as ferramentas devolvem).`,
      `  Automatic compression removes ${short(r.compression.tokens)} tokens from ${r.compression.outputs} outputs (${share(r.compression.tokens, toolTokens)} of what tools return).`,
    ),
    '',
    t('O que fazer', 'What to do'),
    ...tips(r).map((tip, i) => `  ${i + 1}. ${tip}`),
    '',
  ].join('\n');
}

const HELP = t(
  `Uso: compress-token [--days N] [--json]

  --days N  período analisado, em dias (padrão: 30)
  --json    resultado em JSON

Lê o histórico do Claude Code e do Codex neste computador e mostra só totais. Nada é enviado.`,
  `Usage: compress-token [--days N] [--json]

  --days N  period to analyze, in days (default: 30)
  --json    print the result as JSON

Reads the Claude Code and Codex history on this computer and shows only totals. Nothing is sent anywhere.`,
);

/** Comando do terminal. Chamado por index.ts quando não há um cliente MCP do outro lado. */
export async function runXray(args: string[]): Promise<void> {
  let options;
  try {
    options = parseArgs({ args, options: { days: { type: 'string', default: '30' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }).values;
    if (!/^[1-9]\d*$/.test(options.days ?? '')) {
      throw new Error(t('--days precisa de um número inteiro maior que zero', '--days needs a whole number greater than zero'));
    }
  } catch (err) {
    console.error(`${(err as Error).message}\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  if (options.help) return console.log(HELP);

  const report = await buildXray(Number(options.days));
  if (options.json) return console.log(JSON.stringify(report, null, 2));
  if (!report.calls) {
    const none = t(
      `Nenhuma conversa do Claude Code ou do Codex nos últimos ${options.days} dias em`,
      `No Claude Code or Codex conversations in the last ${options.days} days in`,
    );
    return console.log(`${none}\n  ${claudeDir()}\n  ${codexDir()}`);
  }
  console.log(formatXray(report));
  const image = await saveCard(report);
  if (image) console.log(`${t('Imagem para compartilhar, só com totais', 'Image to share, totals only')}: ${image}\n`);
}

/** Grava o cartão em PNG, ou em SVG se a biblioteca de imagem não estiver instalada. */
async function saveCard(report: XrayReport): Promise<string | null> {
  const base = join(homedir(), '.compress-token', 'compress-token-xray');
  const svg = shareCard(report);
  try {
    mkdirSync(dirname(base), { recursive: true });
    try {
      const { default: sharp } = await import('sharp');
      await sharp(Buffer.from(svg)).png().toFile(`${base}.png`);
      return `${base}.png`;
    } catch {
      writeFileSync(`${base}.svg`, svg);
      return `${base}.svg`;
    }
  } catch {
    return null; // sem permissão de escrita: o relatório já foi mostrado
  }
}

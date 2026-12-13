#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { compress } from './compressor.js';
import {
  calculateMetrics,
  recordMetrics,
  recordRaw,
  recordSaved,
  formatMetricsReport,
  loadStats,
} from './metrics.js';
import { smartRead } from './contextManager.js';
import { compressImage, formatImageReport } from './imageCompressor.js';
import { compressStacktrace, formatStacktraceReport } from './stacktraceCompressor.js';
import { compressCsv } from './csvCompressor.js';
import { compressJson, formatJsonReport } from './jsonCompressor.js';
import { formatNumber, t } from './language.js';
import { sourceText } from './sourceText.js';
import { runXray } from './xray.js';
import { compressTerminal } from './terminalCompressor.js';
import { cacheGet, cacheSet, cacheReport, cacheClear, formatCacheReport } from './semanticCache.js';

const server = new Server(
  { name: 'compress-token', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// Definições curtas de propósito: muitos clientes carregam todas em cada conversa.
const str = (description?: string) => ({ type: 'string', description });
const num = (description?: string) => ({ type: 'number', description });
const tags = { type: 'array', items: { type: 'string' } };
const source = { filePath: str(t('Preferido: só o resultado entra na conversa', 'Preferred: only the result enters the conversation')), text: str() };

function tool(name: string, description: string, properties: Record<string, object> = {}, required?: string[]) {
  return { name, description, inputSchema: { type: 'object' as const, properties, required } };
}

const TOOLS = [
  tool(
    'smart_read',
    t('Lê arquivo gastando pouco. Arquivo grande: comece por outline (só a estrutura) e leia o trecho com slice (exato, numerado). full tira comentários. Sem mudança, não repete.', 'Reads a file cheaply. Large file: start with outline (structure only), then read the section with slice (exact, numbered). full drops comments. Unchanged files are not repeated.'),
    { filePath: str(), mode: { type: 'string', enum: ['full', 'outline', 'slice'] }, startLine: num(), endLine: num(t('Inclusiva', 'Inclusive')) },
    ['filePath'],
  ),
  tool('compress_context', t('Resume log ou texto: junta linhas repetidas e mantém erros e avisos.', 'Summarizes a log or text: merges repeated lines, keeps errors and warnings.'), {
    ...source,
    type: { type: 'string', enum: ['auto', 'log', 'code', 'text'] },
  }),
  tool('compress_csv', t('Resume CSV: colunas, tipos, estatísticas e amostra.', 'Summarizes a CSV: columns, types, statistics and a sample.'), { ...source, sampleRows: num(t('Padrão 5', 'Default 5')) }),
  tool('compress_json', t('Resume JSON: tira nulos, encurta textos e listas.', 'Summarizes JSON: drops nulls, shortens strings and lists.'), {
    ...source,
    maxStringLength: num(t('Padrão 200', 'Default 200')),
    maxArrayItems: num(t('Padrão 5', 'Default 5')),
    maxDepth: num(t('Padrão 8', 'Default 8')),
    removeNulls: { type: 'boolean' },
  }),
  tool('compress_stacktrace', t('Tira de um stack trace as linhas de bibliotecas.', 'Drops library lines from a stack trace.'), source),
  tool(
    'compress_image',
    t('Reduz uma imagem antes de lê-la. Salva uma cópia _compressed e devolve o caminho.', 'Shrinks an image before reading it. Saves a _compressed copy and returns its path.'),
    { filePath: str(), maxWidth: num(t('Padrão 1280', 'Default 1280')), maxHeight: num(t('Padrão 1280', 'Default 1280')), quality: num(t('1 a 100, padrão 80', '1 to 100, default 80')), outputPath: str() },
    ['filePath'],
  ),
  tool(
    'cache_get',
    t('Procura resposta já gravada para uma pergunta parecida. Use antes de refazer pesquisa que se repete.', 'Finds a saved answer to a similar question. Use before repeating research.'),
    { prompt: str(), model: str(), tags, threshold: num(t('0 a 1, padrão 0.55', '0 to 1, default 0.55')) },
    ['prompt'],
  ),
  tool('cache_set', t('Grava uma resposta para cache_get reaproveitar.', 'Saves an answer for cache_get to reuse.'), { prompt: str(), response: str(), model: str(), tags }, ['prompt', 'response']),
  tool('cache_report', t('Uso do cache de respostas.', 'Answer cache usage.')),
  tool('cache_clear', t('Apaga todo o cache de respostas.', 'Deletes the whole answer cache.'), { confirm: { type: 'boolean' } }, ['confirm']),
  tool('token_savings_report', t('Total de tokens economizados.', 'Total tokens saved.')),
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

// Tool handlers
const SmartReadInput = z.object({
  filePath: z.string(),
  mode: z.enum(['full', 'outline', 'slice']).optional().default('full'),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
});

const CompressContextInput = z.object({
  text: z.string().optional(),
  filePath: z.string().optional(),
  type: z.enum(['auto', 'log', 'code', 'text']).optional().default('auto'),
});

const CompressStacktraceInput = z.object({
  text: z.string().optional(),
  filePath: z.string().optional(),
});

const CompressCsvInput = z.object({
  text: z.string().optional(),
  filePath: z.string().optional(),
  sampleRows: z.number().int().positive().optional(),
});

const CompressJsonInput = z.object({
  text: z.string().optional(),
  filePath: z.string().optional(),
  maxStringLength: z.number().int().positive().optional(),
  maxArrayItems: z.number().int().positive().optional(),
  removeNulls: z.boolean().optional(),
  maxDepth: z.number().int().positive().optional(),
});

const CompressImageInput = z.object({
  filePath: z.string(),
  maxWidth: z.number().int().positive().optional(),
  maxHeight: z.number().int().positive().optional(),
  quality: z.number().int().min(1).max(100).optional(),
  outputPath: z.string().optional(),
});

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    return await callTool(params.name, params.arguments ?? {});
  } catch (err) {
    return { content: [{ type: 'text', text: `${t('Erro em', 'Error in')} ${params.name}: ${(err as Error).message}` }], isError: true };
  }
});

async function callTool(name: string, args: Record<string, unknown>) {

  if (name === 'smart_read') {
    const input = SmartReadInput.parse(args);
    try {
      const result = smartRead(input.filePath, input.mode, input.startLine, input.endLine);
      /* Bug fix (v1.2): smart_read não registrava economia — stats ficavam subcontando. */
      if (result.savedTokens > 0) {
        /* Reconstrói originalTokens = compressed + saved pra alimentar o acumulador. */
        const compressedTokens = Math.max(
          0,
          Math.ceil(result.content.length / 4),
        );
        recordSaved(compressedTokens + result.savedTokens, compressedTokens);
      }
      const lines = [result.content];
      if (!result.fromCache) {
        lines.push('');
        lines.push(`💾 ${t('Modo', 'Mode')}: ${result.mode} | ${t('Tokens economizados nesta leitura', 'Tokens saved in this read')}: ${result.savedTokens}`);
      }
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text', text: `${t('Erro ao ler arquivo', 'Could not read the file')}: ${msg}` }], isError: true };
    }
  }

  if (name === 'compress_context') {
    const input = CompressContextInput.parse(args);
    const text = sourceText(input);
    // Do arquivo, o original continua no disco: dá para omitir o meio de um log longo.
    const compressed = input.filePath && /^(auto|log)$/.test(input.type) ? compressTerminal(text) : compress(text, input.type);
    const metrics = calculateMetrics(text, compressed);
    recordMetrics(metrics);
    return {
      content: [
        {
          type: 'text',
          text: `${compressed}\n\n---\n${formatMetricsReport(metrics)}`,
        },
      ],
    };
  }

  if (name === 'compress_stacktrace') {
    const input = CompressStacktraceInput.parse(args);
    const text = sourceText(input);
    const result = compressStacktrace(text);
    /* Bug fix (v1.2): stacktrace era quem mais economizava (70-90%) e não registrava. */
    recordRaw(text, result.compressed);
    return { content: [{ type: 'text', text: formatStacktraceReport(result) }] };
  }

  if (name === 'compress_csv') {
    const input = CompressCsvInput.parse(args);
    const text = sourceText(input);
    const result = compressCsv(text, input.sampleRows);
    const savings = Math.round(((text.length - result.report.length) / text.length) * 100);
    recordRaw(text, result.report);
    return {
      content: [{
        type: 'text',
        text: result.report + `\n\n📋 ${t('Linhas originais', 'Original lines')}: ${result.originalLines} → ${result.reportLines} (${t('economizou', 'saved')} ~${Math.max(0, savings)}%)`,
      }],
    };
  }

  if (name === 'compress_json') {
    const input = CompressJsonInput.parse(args);
    const text = sourceText(input);
    if (input.filePath && !isJson(text)) {
      throw new Error(t('o arquivo não é um JSON válido; leia um trecho com smart_read em modo slice', 'the file is not valid JSON; read a section with smart_read in slice mode'));
    }
    const result = compressJson(text, {
      maxStringLength: input.maxStringLength,
      maxArrayItems: input.maxArrayItems,
      removeNulls: input.removeNulls,
      maxDepth: input.maxDepth,
    });
    recordRaw(text, formatJsonReport(result));
    return { content: [{ type: 'text', text: formatJsonReport(result) }] };
  }

  if (name === 'compress_image') {
    const input = CompressImageInput.parse(args);
    try {
      const result = await compressImage(input.filePath, {
        maxWidth: input.maxWidth,
        maxHeight: input.maxHeight,
        quality: input.quality,
        outputPath: input.outputPath,
      });
      /* Bug fix (v1.2): tokens de visão não entravam no acumulador. É a maior economia individual. */
      if (result.estimatedSavedTokens > 0) {
        recordSaved(result.estimatedOriginalTokens, result.estimatedCompressedTokens);
      }
      return { content: [{ type: 'text', text: formatImageReport(result) }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text', text: `${t('Erro ao comprimir imagem', 'Could not compress the image')}: ${msg}` }], isError: true };
    }
  }

  if (name === 'cache_get') {
    const input = z
      .object({
        prompt: z.string(),
        model: z.string().optional(),
        tags: z.array(z.string()).optional(),
        threshold: z.number().min(0).max(1).optional(),
      })
      .parse(args);
    const result = cacheGet(input.prompt, { model: input.model, tags: input.tags, threshold: input.threshold });
    if (!result.hit) {
      return {
        content: [{
          type: 'text',
          text: `🗂 cache MISS — ${t('verifiquei', 'checked')} ${result.checked} ${t('entradas', 'entries')} (threshold ${result.threshold.toFixed(2)}). ${t('Nada semelhante o bastante.', 'Nothing similar enough.')}`,
        }],
      };
    }
    const e = result.entry!;
    const header =
      `🗂 cache HIT — ${t('similaridade', 'similarity')} ${result.similarity!.toFixed(3)} (threshold ${result.threshold.toFixed(2)}) · ` +
      `id ${e.id} · hits ${e.hits} · ${t('tokens poupados', 'tokens saved')} ${e.savedTokens}`;
    return { content: [{ type: 'text', text: `${header}\n\n${e.response}` }] };
  }

  if (name === 'cache_set') {
    const input = z
      .object({
        prompt: z.string(),
        response: z.string(),
        model: z.string().optional(),
        tags: z.array(z.string()).optional(),
      })
      .parse(args);
    const entry = cacheSet(input.prompt, input.response, { model: input.model, tags: input.tags });
    return {
      content: [{
        type: 'text',
        text: `🗂 cache SET · id ${entry.id} · ${t('tokens poupados estimados por hit', 'estimated tokens saved per hit')}: ${entry.savedTokens}`,
      }],
    };
  }

  if (name === 'cache_report') {
    const report = cacheReport();
    return { content: [{ type: 'text', text: formatCacheReport(report) }] };
  }

  if (name === 'cache_clear') {
    const input = z.object({ confirm: z.boolean() }).parse(args);
    if (!input.confirm) {
      return {
        content: [{ type: 'text', text: t('cache_clear: confirm=true é obrigatório.', 'cache_clear: confirm=true is required.') }],
        isError: true,
      };
    }
    const removed = cacheClear();
    return { content: [{ type: 'text', text: `🗂 ${t('cache limpo, entradas removidas', 'cache cleared, entries removed')}: ${removed}` }] };
  }

  if (name === 'token_savings_report') {
    const stats = loadStats();
    const report = [
      t('📈 Relatório de Economia de Tokens — Compress-token', '📈 Token savings report — Compress-token'),
      '',
      `${t('Requisições processadas', 'Requests processed')}: ${stats.totalRequests}`,
      `${t('Tokens originais', 'Original tokens')}: ${formatNumber(stats.totalOriginalTokens)}`,
      `${t('Tokens economizados', 'Tokens saved')}: ${formatNumber(stats.totalSavedTokens)}`,
      `${t('Economia média', 'Average savings')}: ${stats.averageSavingPercent}%`,
      '',
      `📁 ${t('Dados em', 'Data in')}: ~/.compress-token-stats.json`,
    ].join('\n');
    return { content: [{ type: 'text', text: report }] };
  }

  return {
    content: [{ type: 'text', text: `${t('Ferramenta desconhecida', 'Unknown tool')}: ${name}` }],
    isError: true,
  };
}

async function main() {
  // No terminal, ou com opções, mostra o raio-x. Clientes MCP chamam sem opções e falam pelo stdin.
  const args = process.argv.slice(2);
  if (args.length || process.stdin.isTTY) return runXray(args);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Server runs until process exits; no console output to avoid corrupting stdio MCP stream
}

main().catch((err) => {
  process.stderr.write(`compress-token fatal: ${String(err)}\n`);
  process.exit(1);
});

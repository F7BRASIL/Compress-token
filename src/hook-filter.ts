#!/usr/bin/env node
/**
 * Hook do compress-token para o Claude Code. Lê o evento pelo stdin e responde em JSON pelo stdout.
 *
 *   - PostToolUse (Bash/PowerShell): troca saídas longas pela versão comprimida antes de o agente ler.
 *     O original fica em ~/.compress-token/outputs por um dia. Desliga com COMPRESS_TOKEN_AUTO=off.
 *   - PostToolUse (Read): em arquivo grande lido inteiro, sugere smart_read. Nunca altera o conteúdo,
 *     porque o agente precisa do texto exato para editar.
 *   - Stop: relatório de economia.
 *
 * Em qualquer falha não responde nada, e o Claude Code segue com a saída original.
 */
import { readFileSync } from 'fs';
import { estimateTokens, loadStats, recordRaw } from './metrics.js';
import { saveOriginal } from './outputStore.js';
import { compressTerminal } from './terminalCompressor.js';

const MIN_TERMINAL_CHARS = 4000;
const MIN_SAVING = 0.2;
const LARGE_READ_CHARS = 20_000;

interface HookPayload {
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: { command?: string };
  tool_response?: {
    stdout?: string;
    stderr?: string;
    isImage?: boolean;
    persistedOutputPath?: string;
    file?: { content?: string; numLines?: number; totalLines?: number };
  };
}

function emit(output: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', ...output } }));
}

function handleTerminal(payload: HookPayload): void {
  if (/^(off|0|false)$/i.test(process.env.COMPRESS_TOKEN_AUTO ?? '')) return;
  const response = payload.tool_response;
  if (!response || response.isImage) return;
  // Saída enorme: o Claude Code já guardou em arquivo e mostra só uma prévia. Aqui ela chega cortada.
  if (response.persistedOutputPath) return;
  // O agente está consultando um original guardado: precisa vir inteiro.
  if (/\.compress-token[\\/]outputs/.test(payload.tool_input?.command ?? '')) return;

  const stdout = response.stdout ?? '';
  const stderr = response.stderr ?? '';
  const original = stdout && stderr ? `${stdout}\n--- stderr ---\n${stderr}` : stdout + stderr;
  if (original.length < MIN_TERMINAL_CHARS) return;

  const result = { stdout: compressTerminal(stdout), stderr: compressTerminal(stderr) };
  const size = result.stdout.length + result.stderr.length;
  if (size > original.length * (1 - MIN_SAVING)) return;

  const file = saveOriginal(original);
  const note = `[compress-token: saída comprimida de ~${estimateTokens(original)} para ~${Math.ceil(size / 4)} tokens. Original completo: ${file}]\n`;
  const target = result.stdout !== stdout ? 'stdout' : 'stderr';
  result[target] = note + result[target];
  recordRaw(original, result.stdout + result.stderr);
  emit({ updatedToolOutput: { ...response, ...result } });
}

function handleRead(payload: HookPayload): void {
  const file = payload.tool_response?.file;
  if (!file?.content || file.content.length < LARGE_READ_CHARS) return;
  if ((file.numLines ?? 0) < (file.totalLines ?? 0)) return;
  emit({
    additionalContext:
      `[compress-token] Esta leitura custou ~${estimateTokens(file.content)} tokens. Em arquivos grandes, ` +
      'comece por `smart_read` em modo outline e leia só o trecho necessário.',
  });
}

function handleStop(): void {
  const stats = loadStats();
  if (stats.totalRequests === 0) return;
  process.stdout.write(
    '\n📈 compress-token — economia acumulada\n' +
      `   Requisições: ${stats.totalRequests} · ` +
      `Tokens originais: ${stats.totalOriginalTokens.toLocaleString('pt-BR')} · ` +
      `Economizados: ${stats.totalSavedTokens.toLocaleString('pt-BR')} (${stats.averageSavingPercent}%)\n`,
  );
}

try {
  const payload = JSON.parse(readFileSync(0, 'utf-8')) as HookPayload;
  if (payload.hook_event_name === 'Stop') handleStop();
  else if (payload.hook_event_name === 'PostToolUse') {
    if (payload.tool_name === 'Bash' || payload.tool_name === 'PowerShell') handleTerminal(payload);
    else if (payload.tool_name === 'Read') handleRead(payload);
  }
} catch {
  /* falha do hook nunca atrapalha a sessão */
}

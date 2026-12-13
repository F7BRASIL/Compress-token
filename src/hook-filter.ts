#!/usr/bin/env node
/**
 * Hook do compress-token para o Claude Code. Lê o evento pelo stdin e responde em JSON pelo stdout.
 *
 *   - PostToolUse (Bash/PowerShell/Grep): troca a saída pela versão menor antes de o agente ler (autoCompress.ts).
 *     Quando algo é omitido, o original fica em ~/.compress-token/outputs por um dia.
 *   - PostToolUse (Read): em arquivo grande lido inteiro, sugere smart_read. Nunca altera o conteúdo,
 *     porque o agente precisa do texto exato para editar.
 *   - SessionStart: na primeira vez, liga o resumo automático da conversa (autoCompactSetup.ts).
 *   - Stop: avisa o usuário quando a conversa fica longa (longConversation.ts).
 *
 * COMPRESS_TOKEN_AUTO=off desliga tudo. Em qualquer falha não responde nada, e o Claude Code segue com a saída original.
 */
import { readFileSync } from 'fs';
import { enableAutoCompact } from './autoCompactSetup.js';
import { autoCompress, type ToolResponse } from './autoCompress.js';
import { fixedCostNotice } from './fixedCost.js';
import { currentContext, longConversationNotice } from './longConversation.js';
import { estimateTokens, recordSaved } from './metrics.js';
import { saveOriginal } from './outputStore.js';
import { t } from './language.js';

const LARGE_READ_CHARS = 20_000;

interface HookPayload {
  hook_event_name?: string;
  session_id?: string;
  transcript_path?: string;
  tool_name?: string;
  tool_input?: { command?: string };
  tool_response?: ToolResponse & { file?: { content?: string; numLines?: number; totalLines?: number } };
}

function emit(output: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', ...output } }));
}

function handleOutput(tool: string, payload: HookPayload): void {
  const response = payload.tool_response;
  if (!response) return;
  const result = autoCompress(tool, payload.tool_input?.command ?? '', response);
  if (!result) return;

  const { changes } = result;
  let after = result.after;
  if (result.original !== undefined) {
    const file = saveOriginal(result.original);
    const note = t(
      `[compress-token: saída comprimida de ~${Math.ceil(result.before / 4)} para ~${Math.ceil(after / 4)} tokens. Original completo: ${file}]\n`,
      `[compress-token: output compressed from ~${Math.ceil(result.before / 4)} to ~${Math.ceil(after / 4)} tokens. Full original: ${file}]\n`,
    );
    const target = changes.stdout !== (response.stdout ?? '') ? 'stdout' : 'stderr';
    changes[target] = note + changes[target];
    after += note.length;
  }
  recordSaved(Math.ceil(result.before / 4), Math.ceil(after / 4));
  emit({ updatedToolOutput: { ...response, ...changes } });
}

function handleRead(payload: HookPayload): void {
  const file = payload.tool_response?.file;
  if (!file?.content || file.content.length < LARGE_READ_CHARS) return;
  if ((file.numLines ?? 0) < (file.totalLines ?? 0)) return;
  emit({
    additionalContext: t(
      `[compress-token] Esta leitura custou ~${estimateTokens(file.content)} tokens. Em arquivos grandes, comece por \`smart_read\` em modo outline e leia só o trecho necessário.`,
      `[compress-token] This read cost ~${estimateTokens(file.content)} tokens. For large files, start with \`smart_read\` in outline mode and read only the section you need.`,
    ),
  });
}

/** Mensagem que só o usuário vê. */
function notify(systemMessage: string | null): void {
  if (systemMessage) process.stdout.write(JSON.stringify({ systemMessage }));
}

function handleStop(payload: HookPayload): void {
  if (!payload.session_id || !payload.transcript_path) return;
  notify(longConversationNotice(payload.session_id, payload.transcript_path));
}

/** Na abertura da conversa: liga o resumo automático e avisa se ela já nasceu pesada. */
function handleStart(payload: HookPayload): void {
  const parts = [enableAutoCompact()];
  if (payload.session_id && payload.transcript_path) {
    const context = currentContext(payload.transcript_path);
    parts.push(fixedCostNotice(payload.session_id, context));
  }
  notify(parts.filter((p): p is string => p !== null).join('\n') || null);
}

try {
  const payload = JSON.parse(readFileSync(0, 'utf-8')) as HookPayload;
  if (/^(off|0|false)$/i.test(process.env.COMPRESS_TOKEN_AUTO ?? '')) {
    /* desligado pelo usuário */
  } else if (payload.hook_event_name === 'SessionStart') handleStart(payload);
  else if (payload.hook_event_name === 'Stop') handleStop(payload);
  else if (payload.hook_event_name === 'PostToolUse') {
    const tool = payload.tool_name ?? '';
    if (tool === 'Read') handleRead(payload);
    else handleOutput(tool, payload);
  }
} catch {
  /* falha do hook nunca atrapalha a sessão */
}

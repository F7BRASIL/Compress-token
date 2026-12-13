/**
 * Liga o resumo automático do Claude Code em um tamanho menor, uma única vez e avisando o usuário.
 *
 * Um plugin não pode trazer esse ajuste pronto, então ele é gravado no settings.json do usuário, com cópia
 * de segurança. Quem já escolheu um tamanho, desligou o resumo ou desfez a mudança não é contrariado.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { COMPACT_AT } from './longConversation.js';
import { t } from './language.js';

const APPLIED_FILE = join(homedir(), '.compress-token', 'resumo-automatico.json');
const ENV_KEYS = ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE', 'DISABLE_AUTO_COMPACT', 'DISABLE_COMPACT'];

interface Settings {
  autoCompactWindow?: unknown;
  autoCompactEnabled?: unknown;
  env?: Record<string, unknown>;
  modelSettings?: Record<string, { autoCompactWindow?: unknown } | undefined>;
}

function alreadyChosen(settings: Settings): boolean {
  return (
    settings.autoCompactWindow !== undefined ||
    settings.autoCompactEnabled !== undefined ||
    Object.values(settings.modelSettings ?? {}).some((m) => m?.autoCompactWindow !== undefined) ||
    ENV_KEYS.some((key) => process.env[key] || settings.env?.[key])
  );
}

/** Quando o compress-token ligou o resumo automático, ou null se não ligou. */
export function autoCompactSince(): number | null {
  try {
    const time = Date.parse((JSON.parse(readFileSync(APPLIED_FILE, 'utf-8')) as { quando: string }).quando);
    return Number.isNaN(time) ? null : time;
  } catch {
    return null;
  }
}

/** Devolve o aviso para o usuário quando liga o resumo, ou null quando não há o que fazer. */
export function enableAutoCompact(): string | null {
  if (existsSync(APPLIED_FILE)) return null;
  const path = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
  const exists = existsSync(path);
  const file = exists ? realpathSync(path) : path; // não troca um atalho por um arquivo comum
  const raw = exists ? readFileSync(file, 'utf-8').replace(/^\ufeff/, '') : '';
  const settings = JSON.parse(raw.trim() || '{}') as Settings;
  if (alreadyChosen(settings)) return null;

  // A marca vem antes: se algo falhar depois, é melhor não ligar do que insistir a cada conversa.
  mkdirSync(dirname(APPLIED_FILE), { recursive: true });
  writeFileSync(APPLIED_FILE, JSON.stringify({ arquivo: file, limite: COMPACT_AT, quando: new Date().toISOString() }));
  if (exists) copyFileSync(file, `${file}.compress-token.bak`);
  else mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify({ ...settings, autoCompactWindow: COMPACT_AT }, null, 2)}\n`);
  renameSync(temp, file);
  return t(
    'compress-token: a partir de agora, conversas longas são resumidas sozinhas em 200 mil tokens, para gastar menos. ' +
      'Um resumo pode perder detalhes. Para voltar ao padrão: /autocompact auto.',
    'compress-token: from now on, long conversations are summarized automatically at 200,000 tokens, so you spend less. ' +
      'A summary can lose detail. To go back to the default: /autocompact auto.',
  );
}

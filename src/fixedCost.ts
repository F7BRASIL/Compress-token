/**
 * Aviso de peso fixo: quase todo o custo de uma conversa curta já está no que ela carrega antes de a pessoa
 * escrever — plugins, skills, conectores. Medido em 30 dias deste projeto: mediana de 40 mil tokens na primeira
 * chamada, e 71% das conversas nunca usam nenhum conector. O aviso aparece só para o usuário.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { formatNumber, t } from './language.js';

/** Só avisa quando o peso já é grande o bastante para valer a interrupção. */
export const HEAVY_START = 40_000;
/** Nada usado nesta janela conta como parado. */
const IDLE_DAYS = 30;
const MAX_SESSIONS = 50;

/** Calculado a cada uso: o caminho muda quando o teste troca HOME, e no import já estaria congelado. */
const stateFile = (): string => join(homedir(), '.compress-token', 'peso-avisado.json');

/** Ferramentas usadas nas conversas dos últimos dias, lidas do histórico do próprio Claude Code. */
function usedRecently(since: number): Set<string> {
  const used = new Set<string>();
  const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
  const files: string[] = [];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const file = join(d, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith('.jsonl') && statSync(file).mtimeMs >= since) files.push(file);
    }
  };
  walk(dir);
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf-8');
    } catch {
      continue;
    }
    // Só blocos tool_use contam como uso. Procurar o nome solto no texto pegaria a própria
    // mensagem do aviso, e aí nada nunca pareceria parado.
    for (const line of text.split('\n')) {
      if (!line.includes('"tool_use"')) continue;
      try {
        const row = JSON.parse(line) as { message?: { content?: { type?: string; name?: string }[] } };
        for (const block of row.message?.content ?? []) {
          if (block.type === 'tool_use' && block.name) used.add(block.name);
        }
      } catch {
        /* linha cortada */
      }
    }
  }
  return used;
}

/** Conectores que a pessoa tem configurados e que ninguém chamou. */
function idleConnectors(used: Set<string>): string[] {
  const settings = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
  let ids: string[] = [];
  try {
    const file = JSON.parse(readFileSync(settings, 'utf-8')) as { enabledPlugins?: Record<string, boolean> };
    ids = Object.entries(file.enabledPlugins ?? {})
      .filter(([, on]) => on)
      .map(([id]) => id.split('@')[0]);
  } catch {
    return [];
  }
  return ids.filter((id) => {
    const short = id.replace(/^compress-token$/, 'compress-token');
    return !used.has(`mcp__plugin_${short}_${short}`) && ![...used].some((u) => u.startsWith(`mcp__plugin_${short}`));
  });
}

function alreadyWarned(session: string): boolean {
  try {
    const saved = JSON.parse(readFileSync(stateFile(), 'utf-8')) as unknown;
    return Array.isArray(saved) && (saved as string[]).includes(session);
  } catch {
    return false;
  }
}

function remember(session: string): void {
  const saved = (() => {
    try {
      const value = JSON.parse(readFileSync(stateFile(), 'utf-8')) as unknown;
      return Array.isArray(value) ? (value as string[]) : [];
    } catch {
      return [];
    }
  })();
  mkdirSync(dirname(stateFile()), { recursive: true });
  writeFileSync(stateFile(), JSON.stringify([...saved.filter((s) => s !== session), session].slice(-MAX_SESSIONS)));
}

/** Texto do aviso, ou null quando o peso é normal, já foi avisado ou não há nada parado. */
export function fixedCostNotice(session: string, context: number, now = Date.now()): string | null {
  if (context < HEAVY_START) return null;
  if (alreadyWarned(session)) return null;
  const idle = idleConnectors(usedRecently(now - IDLE_DAYS * 24 * 60 * 60 * 1000));
  if (!idle.length) return null;
  remember(session);
  const size = Math.round(context / 1000);
  const list = idle.slice(0, 3).join(', ');
  return t(
    `compress-token: esta conversa já começou com ${size} mil tokens, e ${idle.length} ${idle.length === 1 ? 'plugin' : 'plugins'} ` +
      `que você tem ligado não ${idle.length === 1 ? 'foi usado' : 'foram usados'} em 30 dias (${list}${idle.length > 3 ? ', …' : ''}). ` +
      'Cada um pesa em toda conversa. Veja com /plugin e desligue o que não usa.',
    `compress-token: this conversation already started with ${size}k tokens, and ${idle.length} plugin(s) you have on were not used in 30 days (${list}${idle.length > 3 ? ', …' : ''}). Each one costs on every conversation. Check /plugin and turn off what you do not use.`,
  );
}

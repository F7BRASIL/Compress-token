/** Funções comuns aos testes com o Claude de verdade. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN = path.join(ROOT, 'plugin');
export const PROJECT = { url: 'https://github.com/tj/commander.js', tag: 'v14.0.0' };

/** Baixa o projeto público do teste, sem o histórico do git. */
export function baixarProjeto(work) {
  const base = path.join(work, 'base');
  execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', PROJECT.tag, PROJECT.url, base], { stdio: ['ignore', 'ignore', 'ignore'] });
  fs.rmSync(path.join(base, '.git'), { recursive: true, force: true });
  return base;
}

/**
 * Ambiente limpo: sem conectores da conta nem variáveis da sessão que chamou o teste. O tamanho do resumo
 * automático vai sempre explícito (400 mil é o padrão), para o plugin não mexer na configuração de quem testa.
 */
export function ambiente(limite = '400000') {
  const env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
  for (const key of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|COMPRESS_TOKEN)/.test(key)) delete env[key];
  env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = limite;
  return env;
}

let claudeCache;
export const claudePath = () => (claudeCache ??= claudeBin());

/**
 * Executável do Claude. No Windows o `claude` do PATH é um `claude.cmd`, que o Node não consegue
 * iniciar sem shell (EINVAL) — e com shell, argumentos com espaço se perdem. O `.cmd` é um atalho
 * para `node_modules/@anthropic-ai/claude-code/bin/claude.exe`, então usamos o `.exe` de verdade.
 */
function claudeBin() {
  if (process.platform !== 'win32') return 'claude';
  const probe = spawnSync('where', ['claude'], { encoding: 'utf8' });
  const found = (probe.stdout ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const candidates = [
    ...found.filter((f) => f.toLowerCase().endsWith('.exe')),
    // Ao lado do claude.cmd fica o pacote com o executável real.
    ...found.filter((f) => f.toLowerCase().endsWith('.cmd')).map((f) => path.join(path.dirname(f), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')),
  ];
  const exe = candidates.find((f) => fs.existsSync(f));
  if (!exe) throw new Error(`não encontrei o claude.exe instalado (procurei em: ${found.join(', ') || 'PATH vazio'})`);
  return exe;
}

/** Primeira mensagem de erro da API, quando a execução não chega ao fim. */
export function erroDaApi(rows, end) {
  const synthetic = rows.find((r) => r.type === 'assistant' && r.message?.model === '<synthetic>');
  const texto = synthetic?.message?.content?.[0]?.text;
  if (texto) return texto;
  const api = [end?.api_error, end?.api_error_type, end?.terminal_reason].filter(Boolean).join(' ');
  if (api) return `terminou com ${api}`;
  return end ? `terminou com ${end.subtype ?? 'erro desconhecido'}` : 'nenhuma resposta';
}

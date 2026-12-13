#!/usr/bin/env node
/**
 * Registra o servidor MCP compress-token nos clientes instalados: Claude Code, Cursor, VS Code, Cline e Windsurf.
 * Nunca regrava um arquivo que não conseguiu ler e guarda backup do que altera (ver lib.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CLAUDE_SETTINGS, CLAUDE_STATE, HOME, SERVER_PATH, pluginEnabled, readJson, updateJson } from './lib.mjs';

const NAME = 'compress-token';
const SERVER = { type: 'stdio', command: 'node', args: [SERVER_PATH] };
const MANUAL = `claude mcp add --scope user ${NAME} -- node "${SERVER_PATH}"`;

/** O Claude Code regrava o próprio arquivo o tempo todo, então o registro passa pela CLI dele. */
function runClaude(command) {
  return spawnSync(command, { shell: true, encoding: 'utf8', timeout: 30_000 });
}

function installClaudeCode() {
  if (pluginEnabled(readJson(CLAUDE_SETTINGS))) return '✓ Claude Code: o plugin já traz o servidor';
  const current = readJson(CLAUDE_STATE).mcpServers?.[NAME];
  if (current?.command === 'node' && current.args?.[0] === SERVER_PATH) return '✓ Claude Code: já configurado';
  if (current && runClaude(`claude mcp remove --scope user ${NAME}`).status !== 0) {
    return `✗ Claude Code: não consegui trocar o registro antigo. Rode: claude mcp remove --scope user ${NAME} e depois ${MANUAL}`;
  }
  return runClaude(MANUAL).status === 0 ? '✓ Claude Code: configurado' : `✗ Claude Code: não configurado. Com ele instalado, rode: ${MANUAL}`;
}

function vscodeUserDir() {
  if (process.platform === 'win32') return path.join(HOME, 'AppData', 'Roaming', 'Code', 'User');
  if (process.platform === 'darwin') return path.join(HOME, 'Library', 'Application Support', 'Code', 'User');
  return path.join(HOME, '.config', 'Code', 'User');
}

const CLINE_FILE = 'cline_mcp_settings.json';
const OLD_CLINE_DIR = path.join(vscodeUserDir(), 'globalStorage', 'saoudrizwan.claude-dev', 'settings');

const EDITORS = [
  { label: 'Cursor', installed: path.join(HOME, '.cursor'), file: path.join(HOME, '.cursor', 'mcp.json'), key: 'mcpServers' },
  { label: 'VS Code', installed: vscodeUserDir(), file: path.join(vscodeUserDir(), 'mcp.json'), key: 'servers' },
  { label: 'Cline', installed: path.join(HOME, '.cline'), file: path.join(HOME, '.cline', 'data', 'settings', CLINE_FILE), key: 'mcpServers' },
  { label: 'Cline (versão antiga)', installed: OLD_CLINE_DIR, file: path.join(OLD_CLINE_DIR, CLINE_FILE), key: 'mcpServers' },
  { label: 'Windsurf', installed: path.join(HOME, '.codeium'), file: path.join(HOME, '.codeium', 'windsurf', 'mcp_config.json'), key: 'mcpServers' },
];

/** Troca só o que define o servidor; escolhas do usuário (desativado, aprovações, tempo limite) ficam. */
function withServer(current) {
  return current?.transport ? { ...current, transport: SERVER } : { ...current, ...SERVER };
}

function installEditor({ label, file, key }) {
  try {
    updateJson(file, (o) => {
      const servers = (o[key] ??= {});
      servers[NAME] = withServer(servers[NAME]);
    });
    return `✓ ${label}: ${file}`;
  } catch (err) {
    return `✗ ${label}: ${file} não alterado (${err.message}). Adicione em "${key}": "${NAME}": ${JSON.stringify(SERVER)}`;
  }
}

let claudeResult;
try {
  claudeResult = installClaudeCode();
} catch (err) {
  claudeResult = `✗ Claude Code: ${err.message}. Rode: ${MANUAL}`;
}

console.log('\ncompress-token: configuração do servidor MCP\n');
for (const line of [claudeResult, ...EDITORS.filter((e) => fs.existsSync(e.installed)).map(installEditor)]) console.log('  ' + line);
console.log('\n  Reinicie os editores para ativar.\n');

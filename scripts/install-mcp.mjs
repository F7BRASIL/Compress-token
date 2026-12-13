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

const CODEX_FILE = path.join(HOME, '.codex', 'config.toml');

/** Escapa um caminho para string TOML entre aspas duplas. */
const tomlString = (s) => `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/**
 * O Codex guarda os servidores em TOML, num `config.toml` que também tem modelo, sandbox e provedores.
 * Aqui só a seção `[mcp_servers.compress-token]` é trocada; todo o resto fica byte a byte igual.
 * Devolve o texto novo, ou null quando já está certo.
 */
export function setCodexServer(toml, serverPath) {
  const bom = toml.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = bom ? toml.slice(1) : toml;
  const section = `[mcp_servers.${NAME}]`;
  const start = body.indexOf(section);
  const block = `${section}\ncommand = "node"\nargs = [${tomlString(serverPath)}]\n`;
  if (start === -1) {
    // Sem a seção: entra no fim, com uma linha em branco de separação.
    const base = body.replace(/\s*$/, '');
    return body.includes(section) ? null : `${bom}${base ? `${base}\n\n` : ''}${block}`;
  }
  // A seção vai até a próxima linha que abre colchete, ou o fim do arquivo.
  const rest = body.slice(start + section.length);
  const next = rest.search(/\n(?=\s*\[)/);
  const end = next === -1 ? body.length : start + section.length + next + 1;
  // Só o que estiver logo abaixo do cabeçalho pertence a esta seção (até uma linha em branco ou outro cabeçalho).
  const current = body.slice(start, end);
  if (current.trim() === block.trim()) return null;
  const before = body.slice(0, start).replace(/\s+$/, '');
  const after = body.slice(end).replace(/^\s+/, '');
  return `${bom}${before ? `${before}\n\n` : ''}${block}${after ? `\n${after}` : ''}`;
}

function installCodex() {
  const file = CODEX_FILE;
  let current = '';
  if (fs.existsSync(file)) {
    current = fs.readFileSync(file, 'utf8');
    // Um config.toml que não parece TOML não é nosso para mexer.
    if (!/^\s*(#|\[|[A-Za-z_][\w.-]*\s*=)/m.test(current)) throw new Error('o conteúdo não parece TOML');
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const next = setCodexServer(current, SERVER_PATH);
  if (next === null) return '✓ Codex: já configurado';
  if (current) fs.copyFileSync(file, `${file}.compress-token.bak`);
  fs.writeFileSync(file, next, 'utf8');
  return `✓ Codex: ${file}`;
}

console.log('\ncompress-token: configuração do servidor MCP\n');
const codexLine = fs.existsSync(path.join(HOME, '.codex'))
  ? (() => {
      try {
        return installCodex();
      } catch (err) {
        return `✗ Codex: ${CODEX_FILE} não alterado (${err.message}). Adicione: [mcp_servers.${NAME}] com command = "node" e args = ["${SERVER_PATH}"]`;
      }
    })()
  : null;
const lines = [claudeResult, ...EDITORS.filter((e) => fs.existsSync(e.installed)).map(installEditor)];
if (codexLine) lines.push(codexLine);
for (const line of lines) console.log('  ' + line);
console.log('\n  Reinicie os editores para ativar.\n');

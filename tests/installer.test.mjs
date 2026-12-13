import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tempHome, testEnv, fakeClaude, pathWith, runScript, write, readJson } from './helpers.mjs';

const INDEX = path.join(ROOT, 'build', 'index.js');
const HOOK = path.join(ROOT, 'build', 'hook-filter.js');

function vscodeUserDir(home) {
  if (process.platform === 'win32') return path.join(home, 'AppData', 'Roaming', 'Code', 'User');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Code', 'User');
  return path.join(home, '.config', 'Code', 'User');
}

test('settings.json do VS Code com comentários fica intacto', (t) => {
  const home = tempHome(t);
  const file = path.join(vscodeUserDir(home), 'settings.json');
  const original = '{\n  // meu tema\n  "workbench.colorTheme": "Dark",\n}\n';
  write(file, original);
  runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});

test('arquivo de MCP que não dá para ler fica intacto e o instalador avisa', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.cursor', 'mcp.json');
  const original = '{\n  // servidores\n  "mcpServers": { "outro": { "command": "x" } }\n}\n';
  write(file, original);
  const r = runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.match(r.out, /Cursor.*não alterado/);
});

test('mantém os outros servidores e guarda backup do arquivo anterior', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.cursor', 'mcp.json');
  const original = '{"mcpServers":{"outro":{"command":"x"}}}';
  write(file, original);
  runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  const servers = readJson(file).mcpServers;
  assert.deepEqual(servers.outro, { command: 'x' });
  assert.deepEqual(servers['compress-token'].args, [INDEX]);
  assert.equal(fs.readFileSync(file + '.compress-token.bak', 'utf8'), original);
});

test('VS Code recebe o servidor em mcp.json', (t) => {
  const home = tempHome(t);
  fs.mkdirSync(vscodeUserDir(home), { recursive: true });
  runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  const o = readJson(path.join(vscodeUserDir(home), 'mcp.json'));
  assert.deepEqual(o.servers['compress-token'].args, [INDEX]);
});

test('não cria pasta de editor que não está instalado', (t) => {
  const home = tempHome(t);
  runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  assert.equal(fs.existsSync(path.join(home, '.cursor')), false);
});

test('Claude Code é registrado pela CLI no escopo do usuário', (t) => {
  const home = tempHome(t);
  const claude = fakeClaude(home);
  runScript('scripts/install-mcp.mjs', testEnv(home, claude.pathEnv));
  assert.deepEqual(claude.calls(), [['mcp', 'add', '--scope', 'user', 'compress-token', '--', 'node', INDEX]]);
});

test('Claude Code já registrado com o mesmo caminho não é mexido', (t) => {
  const home = tempHome(t);
  const claude = fakeClaude(home);
  write(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'compress-token': { command: 'node', args: [INDEX] } } }));
  runScript('scripts/install-mcp.mjs', testEnv(home, claude.pathEnv));
  assert.deepEqual(claude.calls(), []);
});

test('registro antigo do Claude Code é trocado pelo caminho novo', (t) => {
  const home = tempHome(t);
  const claude = fakeClaude(home);
  write(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'compress-token': { command: 'node', args: ['/velho/index.js'] } } }));
  runScript('scripts/install-mcp.mjs', testEnv(home, claude.pathEnv));
  assert.deepEqual(claude.calls().map((c) => c.slice(0, 2)), [['mcp', 'remove'], ['mcp', 'add']]);
});

test('sem a CLI do Claude Code, mostra o comando para rodar à mão', (t) => {
  const home = tempHome(t);
  const r = runScript('scripts/install-mcp.mjs', testEnv(home, pathWith()));
  assert.match(r.out, /claude mcp add --scope user compress-token/);
});

test('hook antigo em outro caminho é substituído, sem duplicar nem tocar nos alheios', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.claude', 'settings.json');
  const old = { type: 'command', command: 'node /cache/compress-token/build/hook-filter.js' };
  const other = { matcher: 'Bash', hooks: [{ type: 'command', command: 'meu-hook' }] };
  write(file, JSON.stringify({ model: 'opus', hooks: { UserPromptSubmit: [{ hooks: [old] }], PostToolUse: [other, { matcher: 'Read|Bash|Grep', hooks: [old] }], Stop: [{ hooks: [old] }] } }));
  runScript('scripts/install-hooks.mjs', testEnv(home));
  const s = readJson(file);
  assert.equal(s.model, 'opus');
  assert.deepEqual(s.hooks.PostToolUse[0], other);
  assert.equal(s.hooks.PostToolUse.length, 2);
  assert.equal(s.hooks.PostToolUse[1].matcher, 'Bash|PowerShell|Read');
  assert.ok(s.hooks.PostToolUse[1].hooks[0].command.includes(HOOK));
  assert.equal(JSON.stringify(s).includes('/cache/'), false);
});

test('instalar os hooks duas vezes dá o mesmo resultado', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.claude', 'settings.json');
  runScript('scripts/install-hooks.mjs', testEnv(home));
  const first = fs.readFileSync(file, 'utf8');
  runScript('scripts/install-hooks.mjs', testEnv(home));
  assert.equal(fs.readFileSync(file, 'utf8'), first);
});

test('com o plugin ativo, os hooks não são instalados de novo', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.claude', 'settings.json');
  write(file, JSON.stringify({ enabledPlugins: { 'compress-token@f7brasil': true } }));
  runScript('scripts/install-hooks.mjs', testEnv(home));
  assert.equal(readJson(file).hooks, undefined);
});

test('desinstalar tira só os hooks do compress-token', (t) => {
  const home = tempHome(t);
  const file = path.join(home, '.claude', 'settings.json');
  const other = { matcher: 'Bash', hooks: [{ type: 'command', command: 'node /outro/hook-filter.js' }] };
  write(file, JSON.stringify({ hooks: { PostToolUse: [other] } }));
  runScript('scripts/install-hooks.mjs', testEnv(home));
  runScript('scripts/uninstall-hooks.mjs', testEnv(home));
  assert.deepEqual(readJson(file).hooks, { PostToolUse: [other] });
});

test('postinstall só configura a máquina em instalação global', (t) => {
  const home = tempHome(t);
  const settings = path.join(home, '.claude', 'settings.json');
  const local = runScript('scripts/postinstall.mjs', testEnv(home, { ...pathWith(), npm_config_global: '' }));
  assert.equal(local.status, 0);
  assert.equal(fs.existsSync(settings), false);
  const global = runScript('scripts/postinstall.mjs', testEnv(home, { ...pathWith(), npm_config_global: 'true' }));
  assert.equal(global.status, 0);
  assert.equal(fs.existsSync(settings), true);
});

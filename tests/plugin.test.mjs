import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT, fakeClaude, readJson, runScript, tempHome, testEnv, write } from './helpers.mjs';

const PLUGIN = path.join(ROOT, 'plugin');

/** Copia o plugin para fora do repositório, como o Claude Code faz ao instalar: sem node_modules por perto. */
function installedCopy(home) {
  const dir = path.join(home, 'plugin instalado');
  fs.cpSync(PLUGIN, dir, { recursive: true });
  return dir;
}
async function connect(t, home, extra = {}) {
  const client = new Client({ name: 'teste', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(installedCopy(home), 'dist', 'server.cjs')],
    env: testEnv(home, extra),
  }));
  t.after(() => client.close());
  return client;
}

test('servidor do plugin funciona sozinho, sem npm install', async (t) => {
  const home = tempHome(t);
  const client = await connect(t, home);
  const { tools } = await client.listTools();
  assert.ok(tools.some((x) => x.name === 'smart_read'));
  const log = Array(10).fill('2026-12-12 10:00:01 ERROR caiu').join('\n');
  const r = await client.callTool({ name: 'compress_context', arguments: { text: log, type: 'log' } });
  assert.match(r.content[0].text, /x10 repetições/);
});

test('sem a biblioteca de imagem, compress_image diz como instalar', async (t) => {
  const home = tempHome(t);
  const data = path.join(home, 'dados');
  const image = path.join(home, 'foto.png');
  write(image, 'x');
  const client = await connect(t, home, { CLAUDE_PLUGIN_DATA: data });
  const r = await client.callTool({ name: 'compress_image', arguments: { filePath: image } });
  assert.equal(r.isError, true);
  assert.ok(r.content[0].text.includes(`npm install --prefix "${data}" sharp`), r.content[0].text);
});

test('hook do plugin comprime sozinho, sem npm install', (t) => {
  const home = tempHome(t);
  const script = path.relative(ROOT, path.join(installedCopy(home), 'dist', 'hook.cjs'));
  const payload = { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'x' }, tool_response: { stdout: 'linha igual a outra\n'.repeat(500), stderr: '' } };
  const r = runScript(script, testEnv(home), JSON.stringify(payload));
  assert.match(JSON.parse(r.out).hookSpecificOutput.updatedToolOutput.stdout, /repetições/);
});

test('raio-x do plugin funciona sozinho, e a skill chama o arquivo certo', (t) => {
  const home = tempHome(t);
  const plugin = installedCopy(home);
  const skill = fs.readFileSync(path.join(plugin, 'skills', 'xray', 'SKILL.md'), 'utf8');
  const file = /\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/.exec(skill)?.[1];
  const r = spawnSync(process.execPath, [path.join(plugin, file), '--days', '30'], { env: testEnv(home), encoding: 'utf8' });
  assert.match(r.stdout, /Nenhuma conversa/);
});

test('arquivos gerados do plugin estão em dia com o código', () => {
  const files = ['dist/server.cjs', 'dist/hook.cjs', 'skills/compress-token/SKILL.md', '.claude-plugin/plugin.json'];
  const snapshot = () => files.map((f) => fs.readFileSync(path.join(PLUGIN, f), 'utf8').replaceAll('\r\n', '\n'));
  const before = snapshot();
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-plugin.mjs')]);
  assert.ok(JSON.stringify(snapshot()) === JSON.stringify(before), 'rode npm run build:plugin e faça commit de plugin/');
});

test('versão é a mesma em todos os manifestos', () => {
  const { version } = readJson(path.join(ROOT, 'package.json'));
  const server = readJson(path.join(ROOT, 'server.json'));
  assert.equal(readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json')).version, version);
  assert.deepEqual([server.version, server.packages[0].version], [version, version]);
});

test('com o plugin ativo, o instalador não registra um segundo servidor no Claude Code', (t) => {
  const home = tempHome(t);
  const claude = fakeClaude(home);
  write(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'compress-token@f7brasil': true } }));
  runScript('scripts/install-mcp.mjs', testEnv(home, claude.pathEnv));
  assert.deepEqual(claude.calls(), []);
});

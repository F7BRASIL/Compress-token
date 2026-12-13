import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, ROOT, runScript, tempHome, testEnv, write } from './helpers.mjs';

const settingsOf = (home) => path.join(home, '.claude', 'settings.json');

/** Simula a abertura de uma conversa. */
function start(home, env = {}, payload = {}) {
  const r = runScript('build/hook-filter.js', testEnv(home, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '', ...env }), JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 's1', ...payload }));
  assert.deepEqual([r.status, r.err], [0, '']);
  return r.out ? JSON.parse(r.out) : null;
}

test('na primeira vez liga o resumo automático, preserva o resto e explica como desfazer', (t) => {
  const home = tempHome(t);
  const before = { model: 'opus', permissions: { allow: ['Bash(ls)'] } };
  write(settingsOf(home), JSON.stringify(before));
  const out = start(home);
  assert.deepEqual(readJson(settingsOf(home)), { ...before, autoCompactWindow: 200_000 });
  assert.deepEqual(readJson(`${settingsOf(home)}.compress-token.bak`), before);
  assert.deepEqual(Object.keys(out), ['systemMessage']);
  for (const s of [/200 mil/, /\/autocompact auto/]) assert.match(out.systemMessage, s);
});

test('funciona para quem ainda não tem settings.json', (t) => {
  const home = tempHome(t);
  fs.mkdirSync(path.join(home, '.claude'));
  assert.ok(start(home));
  assert.deepEqual(readJson(settingsOf(home)), { autoCompactWindow: 200_000 });
});

test('respeita quem já escolheu outro tamanho ou desligou o resumo', (t) => {
  for (const chosen of [
    { autoCompactWindow: 500_000 },
    { autoCompactEnabled: false },
    { modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 'auto' } } },
    { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000' } },
    { env: { DISABLE_AUTO_COMPACT: '1' } },
  ]) {
    const home = tempHome(t);
    write(settingsOf(home), JSON.stringify(chosen));
    assert.equal(start(home), null);
    assert.deepEqual(readJson(settingsOf(home)), chosen);
  }
});

test('respeita a escolha feita por variável de ambiente', (t) => {
  for (const env of [{ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000' }, { DISABLE_AUTO_COMPACT: '1' }, { COMPRESS_TOKEN_AUTO: 'off' }]) {
    const home = tempHome(t);
    write(settingsOf(home), '{}');
    assert.equal(start(home, env), null);
    assert.deepEqual(readJson(settingsOf(home)), {});
  }
});

test('se o usuário desfizer, não liga de novo', (t) => {
  const home = tempHome(t);
  write(settingsOf(home), '{}');
  assert.ok(start(home));
  assert.equal(start(home), null);
  write(settingsOf(home), '{"model":"opus"}');
  assert.equal(start(home), null);
  assert.deepEqual(readJson(settingsOf(home)), { model: 'opus' });
});

test('não toca em settings.json que não consegue ler', (t) => {
  const home = tempHome(t);
  const text = '{ // comentário\n "model": "opus" }';
  write(settingsOf(home), text);
  assert.equal(start(home), null);
  assert.equal(fs.readFileSync(settingsOf(home), 'utf8'), text);
});

test('respeita CLAUDE_CONFIG_DIR', (t) => {
  const home = tempHome(t);
  const dir = path.join(home, 'outra');
  write(path.join(dir, 'settings.json'), '{}');
  assert.ok(start(home, { CLAUDE_CONFIG_DIR: dir }));
  assert.equal(readJson(path.join(dir, 'settings.json')).autoCompactWindow, 200_000);
  assert.ok(!fs.existsSync(settingsOf(home)));
});

test('settings.json que é atalho para outro arquivo continua sendo atalho', { skip: process.platform === 'win32' }, (t) => {
  const home = tempHome(t);
  const real = path.join(home, 'dotfiles', 'settings.json');
  write(real, '{}');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.symlinkSync(real, settingsOf(home));
  assert.ok(start(home));
  assert.ok(fs.lstatSync(settingsOf(home)).isSymbolicLink());
  assert.equal(readJson(real).autoCompactWindow, 200_000);
});

test('o plugin e o instalador do npm registram a abertura da conversa', (t) => {
  assert.equal(readJson(path.join(ROOT, 'plugin', 'hooks', 'hooks.json')).hooks.SessionStart[0].matcher, 'startup');
  const home = tempHome(t);
  write(settingsOf(home), '{}');
  runScript('scripts/install-hooks.mjs', testEnv(home));
  assert.equal(readJson(settingsOf(home)).hooks.SessionStart[0].matcher, 'startup');
});

test('conversa retomada já grande não recebe palpite sobre plugins na abertura', (t) => {
  const home = tempHome(t);
  const transcript = path.join(home, 's1.jsonl');
  const usage = { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 358_000 };
  write(transcript, `${JSON.stringify({ type: 'assistant', message: { model: 'm', usage, content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'superpowers:brainstorming' } }] } })}\n`);
  write(settingsOf(home), JSON.stringify({ autoCompactWindow: 200_000, enabledPlugins: { 'superpowers@dir': true } }));
  assert.equal(start(home, {}, { transcript_path: transcript }), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tempHome, testEnv, write } from './helpers.mjs';

const SECRET = 'SEGREDO-9271';
const usage = (input, write, read, output) => ({ input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: output });
const assistant = (id, sessionId, u, content, timestamp = new Date().toISOString()) => ({ type: 'assistant', sessionId, timestamp, uuid: `${id}-${Math.random()}`, message: { id, model: 'm', usage: u, content } });
const result = (id, sessionId, text, toolUseResult, timestamp = new Date().toISOString()) => ({ type: 'user', sessionId, timestamp, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] }, toolUseResult });
const save = (dir, name, rows) => write(path.join(dir, 'projects', 'p1', name), rows.map((r) => JSON.stringify(r)).join('\n') + '\n{linha quebrada\n');
const grep = Array.from({ length: 40 }, (_, i) => `src/modulos/pagamentos/portal.ts:${i + 1}:${SECRET}`).join('\n');

function run(home, args = [], extra = {}) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build', 'index.js'), ...(args.length ? args : ['--days', '30'])], { env: testEnv(home, extra), encoding: 'utf8' });
  // No Windows, a biblioteca de imagem reclama da pasta de usuário falsa do teste.
  return { status: r.status, out: r.stdout, err: r.stderr.replace(/^Fontconfig error.*\r?\n/gm, '') };
}
function history(home) {
  const dir = path.join(home, '.claude');
  save(dir, 's1.jsonl', [
    // A mesma resposta ocupa várias linhas, com o uso repetido: conta uma vez.
    assistant('m1', 's1', usage(10, 50_000, 0, 5), [{ type: 'text', text: 'a'.repeat(400) }]),
    assistant('m1', 's1', usage(10, 50_000, 0, 300), [{ type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: SECRET } }]),
    result('t1', 's1', grep, { mode: 'content', content: grep }),
    assistant('m2', 's1', usage(0, 1000, 349_990, 700), [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'a' } }]),
    result('t2', 's1', 'x'.repeat(8000), { type: 'text', file: {} }),
  ]);
  return dir;
}

test('soma os tokens informados pela API sem contar a mesma resposta duas vezes', (t) => {
  const home = tempHome(t);
  history(home);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual(r.tokens, { newInput: 10, cacheWrite: 51_000, cacheRead: 349_990, output: 1000 });
  assert.equal(r.calls, 2);
  assert.equal(r.conversations, 1);
  assert.equal(r.averageContext, 200_500);
  assert.equal(r.startContext, 50_010);
});

test('mede a economia com a mesma regra do hook', (t) => {
  const home = tempHome(t);
  history(home);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.equal(r.tools[0].name, 'Read');
  assert.ok(r.compression.tokens > 200 && r.compression.tokens < 400, String(r.compression.tokens));
});

test('conversa retomada em outro arquivo não conta em dobro', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  fs.copyFileSync(path.join(dir, 'projects', 'p1', 's1.jsonl'), path.join(dir, 'projects', 'p1', 's2.jsonl'));
  assert.equal(JSON.parse(run(home, ['--json']).out).calls, 2);
});

test('--days limita o período', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  save(dir, 'velha.jsonl', [assistant('m9', 's9', usage(1, 1, 1, 1), [], '2020-01-01T00:00:00Z')]);
  assert.equal(JSON.parse(run(home, ['--json', '--days', '7']).out).calls, 2);
  assert.equal(JSON.parse(run(home, ['--json', '--days', '99999']).out).calls, 3);
});

test('contexto inicial ignora conversa que começou antes do período', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  save(dir, 'longa.jsonl', [
    assistant('m7', 's7', usage(0, 20_000, 0, 1), [], '2020-01-01T00:00:00Z'),
    assistant('m8', 's7', usage(0, 0, 900_000, 1), []),
  ]);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual([r.calls, r.startContext], [3, 50_010]);
});

test('relatório mostra entrada, saída e sugestões, e nunca o conteúdo das conversas', (t) => {
  const home = tempHome(t);
  history(home);
  const { out, err, status } = run(home);
  assert.deepEqual([status, err], [0, '']);
  for (const s of [/Entrada/, /Saída/, /conversa nova/, /plugins/, /Compress-token/]) assert.match(out, s);
  assert.ok(!out.includes(SECRET));
  assert.ok(!run(home, ['--json']).out.includes(SECRET));
});

test('simula quanto seria relido a menos com resumo automático em 200 mil tokens', (t) => {
  const home = tempHome(t);
  // 50 mil, 60 mil ... 450 mil tokens: passaria do limite duas vezes.
  save(path.join(home, '.claude'), 'longa.jsonl', Array.from({ length: 41 }, (_, i) => assistant(`l${i}`, 'l', usage(0, 0, 50_000 + i * 10_000, 1), [])));
  const { autoCompact: r } = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual(r, { limit: 200_000, reduction: 45, times: 2 });
  const { out } = run(home);
  assert.match(out, /\/autocompact 200k/);
  assert.match(out, /45%/);
});

test('não sugere resumo automático a quem já tem conversas curtas', (t) => {
  const home = tempHome(t);
  save(path.join(home, '.claude'), 'curta.jsonl', [assistant('c1', 'c', usage(0, 0, 20_000, 1), []), assistant('c2', 'c', usage(0, 0, 40_000, 1), [])]);
  assert.equal(JSON.parse(run(home, ['--json']).out).autoCompact.reduction, 0);
  assert.doesNotMatch(run(home).out, /autocompact/);
});

test('sem histórico, explica onde procurou', (t) => {
  const { out, status } = run(tempHome(t));
  assert.equal(status, 0);
  assert.match(out, /Nenhuma conversa/);
});

test('respeita CLAUDE_CONFIG_DIR', (t) => {
  const home = tempHome(t);
  history(home);
  fs.renameSync(path.join(home, '.claude'), path.join(home, 'outra'));
  assert.equal(JSON.parse(run(home, ['--json'], { CLAUDE_CONFIG_DIR: path.join(home, 'outra') }).out).calls, 2);
});

test('opção inválida mostra a ajuda', (t) => {
  const { status, err } = run(tempHome(t), ['--days', 'abc']);
  assert.equal(status, 1);
  assert.match(err, /--days/);
});

const codexRow = (total, input, cached, output) => ({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output } } } });

test('soma também o Codex, sem contar duas vezes o mesmo aviso de uso', (t) => {
  const home = tempHome(t);
  history(home);
  const rows = [codexRow(1100, 1000, 0, 100), codexRow(1100, 1000, 0, 100), { type: 'event_msg', payload: { type: 'token_count', info: null } }, codexRow(3200, 2000, 900, 100)];
  write(path.join(home, '.codex', 'sessions', '2026', '12', 'rollout-a.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual(r.sources.map((s) => [s.name, s.calls]), [['Claude Code', 2], ['Codex', 2]]);
  assert.deepEqual(r.tokens, { newInput: 10 + 2100, cacheWrite: 51_000, cacheRead: 349_990 + 900, output: 1200 });
  assert.equal(r.conversations, 2);
  assert.match(run(home).out, /Codex/);
});

test('só com Codex também funciona', (t) => {
  const home = tempHome(t);
  write(path.join(home, 'cx', 'sessions', 'a.jsonl'), JSON.stringify(codexRow(1100, 1000, 0, 100)));
  const r = JSON.parse(run(home, ['--json'], { CODEX_HOME: path.join(home, 'cx') }).out);
  assert.equal(r.calls, 1);
});

/** Sessão do Cline, no formato que ele grava hoje: uso em `metrics`, tempo em epoch ms. */
const clineSession = (name, messages) => ({ version: 1, updated_at: new Date().toISOString(), agent: 'lead', sessionId: name, origin: { source: 'vscode' }, messages });
const clineMsg = (input, output, cached, ts = Date.now()) => ({ id: `m${ts}${Math.random()}`, role: 'assistant', content: [{ type: 'text', text: 'ok' }], ts, modelInfo: { id: 'x', provider: 'cline-pass' }, metrics: { inputTokens: input, outputTokens: output, cacheReadTokens: cached, cacheWriteTokens: 0 } });

test('soma também o Cline, lendo o uso de metrics', (t) => {
  const home = tempHome(t);
  write(path.join(home, '.cline', 'data', 'sessions', 's1', 's1.messages.json'), JSON.stringify(clineSession('s1', [clineMsg(1000, 100, 400), clineMsg(2000, 200, 0)])));
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual(r.sources.map((s) => [s.name, s.calls]), [['Cline', 2]]);
  assert.deepEqual(r.tokens, { newInput: 2600, cacheWrite: 0, cacheRead: 400, output: 300 });
});

test('Cline sem uso registrado não inventa chamada', (t) => {
  const home = tempHome(t);
  write(path.join(home, '.cline', 'data', 'sessions', 's1', 's1.messages.json'), JSON.stringify(clineSession('s1', [{ id: 'a', role: 'user', content: [], ts: Date.now() }])));
  assert.equal(JSON.parse(run(home, ['--json']).out).calls, 0);
});

test('sessão do Cline quebrada não derruba o relatório', (t) => {
  const home = tempHome(t);
  history(home);
  write(path.join(home, '.cline', 'data', 'sessions', 's1', 's1.messages.json'), '{"messages": [truncado');
  assert.equal(JSON.parse(run(home, ['--json']).out).calls, 2);
});

test('as três fontes aparecem juntas no relatório', (t) => {
  const home = tempHome(t);
  history(home);
  write(path.join(home, '.codex', 'sessions', 'a.jsonl'), JSON.stringify(codexRow(1100, 1000, 0, 100)));
  write(path.join(home, '.cline', 'data', 'sessions', 's1', 's1.messages.json'), JSON.stringify(clineSession('s1', [clineMsg(500, 50, 0)])));
  const { out } = run(home);
  for (const name of ['Claude Code', 'Codex', 'Cline']) assert.match(out, new RegExp(name));
});

test('em inglês para quem não usa o sistema em português', (t) => {
  const home = tempHome(t);
  history(home);
  const { out } = run(home, [], { COMPRESS_TOKEN_LANG: 'en' });
  assert.match(out, /of your tokens were the same conversation being read again/);
  assert.match(out, /87\.1%/);
  assert.doesNotMatch(out, /[ãçõáéíóú]/);
});

test('gera uma imagem para compartilhar, sem nada além de totais', async (t) => {
  const home = tempHome(t);
  history(home);
  const { out } = run(home);
  const file = /(\S.*compress-token-xray\.png)/.exec(out)[1].trim().replace(/^.*?: /, '');
  const { width, height } = await (await import('sharp')).default(file).metadata();
  assert.deepEqual([width, height], [1200, 630]);
});

test('compara o antes e o depois de ligar o resumo automático', (t) => {
  const home = tempHome(t);
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
  write(path.join(home, '.compress-token', 'resumo-automatico.json'), JSON.stringify({ quando: day(5) }));
  const calls = (prefix, n, size, when) => Array.from({ length: n }, (_, i) => assistant(`${prefix}${i}`, prefix, usage(0, 0, size, 1), [], when));
  save(path.join(home, '.claude'), 'a.jsonl', [...calls('antes', 60, 200_000, day(8)), ...calls('depois', 60, 100_000, day(2))]);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual([r.sinceAutoCompact.before, r.sinceAutoCompact.after, r.sinceAutoCompact.change], [200_000, 100_000, -50]);
  assert.match(run(home).out, /-50%|−50%/);
});

test('com poucas chamadas não arrisca comparar antes e depois', (t) => {
  const home = tempHome(t);
  history(home);
  write(path.join(home, '.compress-token', 'resumo-automatico.json'), JSON.stringify({ quando: new Date(Date.now() - 864e5).toISOString() }));
  assert.equal(JSON.parse(run(home, ['--json']).out).sinceAutoCompact, null);
});

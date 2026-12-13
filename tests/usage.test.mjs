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
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build', 'diagnostico.js'), ...args], { env: testEnv(home, extra), encoding: 'utf8' });
  return { status: r.status, out: r.stdout, err: r.stderr };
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
  assert.deepEqual(r.tokens, { novaEntrada: 10, gravadaNoCache: 51_000, relidaDoCache: 349_990, saida: 1000 });
  assert.equal(r.chamadas, 2);
  assert.equal(r.conversas, 1);
  assert.equal(r.contextoMedio, 200_500);
  assert.equal(r.contextoInicial, 50_010);
});

test('mede a economia com a mesma regra do hook', (t) => {
  const home = tempHome(t);
  history(home);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.equal(r.ferramentas[0].nome, 'Read');
  assert.ok(r.compressToken.tokens > 200 && r.compressToken.tokens < 400, String(r.compressToken.tokens));
});

test('conversa retomada em outro arquivo não conta em dobro', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  fs.copyFileSync(path.join(dir, 'projects', 'p1', 's1.jsonl'), path.join(dir, 'projects', 'p1', 's2.jsonl'));
  assert.equal(JSON.parse(run(home, ['--json']).out).chamadas, 2);
});

test('--dias limita o período', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  save(dir, 'velha.jsonl', [assistant('m9', 's9', usage(1, 1, 1, 1), [], '2020-01-01T00:00:00Z')]);
  assert.equal(JSON.parse(run(home, ['--json', '--dias', '7']).out).chamadas, 2);
  assert.equal(JSON.parse(run(home, ['--json', '--dias', '99999']).out).chamadas, 3);
});

test('contexto inicial ignora conversa que começou antes do período', (t) => {
  const home = tempHome(t);
  const dir = history(home);
  save(dir, 'longa.jsonl', [
    assistant('m7', 's7', usage(0, 20_000, 0, 1), [], '2020-01-01T00:00:00Z'),
    assistant('m8', 's7', usage(0, 0, 900_000, 1), []),
  ]);
  const r = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual([r.chamadas, r.contextoInicial], [3, 50_010]);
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
  const { resumoAutomatico: r } = JSON.parse(run(home, ['--json']).out);
  assert.deepEqual(r, { limite: 200_000, reducao: 45, vezes: 2 });
  const { out } = run(home);
  assert.match(out, /\/autocompact 200k/);
  assert.match(out, /45%/);
});

test('não sugere resumo automático a quem já tem conversas curtas', (t) => {
  const home = tempHome(t);
  save(path.join(home, '.claude'), 'curta.jsonl', [assistant('c1', 'c', usage(0, 0, 20_000, 1), []), assistant('c2', 'c', usage(0, 0, 40_000, 1), [])]);
  assert.equal(JSON.parse(run(home, ['--json']).out).resumoAutomatico.reducao, 0);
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
  assert.equal(JSON.parse(run(home, ['--json'], { CLAUDE_CONFIG_DIR: path.join(home, 'outra') }).out).chamadas, 2);
});

test('opção inválida mostra a ajuda', (t) => {
  const { status, err } = run(tempHome(t), ['--dias', 'abc']);
  assert.equal(status, 1);
  assert.match(err, /--dias/);
});

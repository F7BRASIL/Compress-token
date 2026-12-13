import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readJson, ROOT, runScript, tempHome, testEnv, write } from './helpers.mjs';

const call = (context, extra = {}) => JSON.stringify({ type: 'assistant', message: { id: `m${context}`, model: 'm', usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: context - 10, output_tokens: 5 }, content: [] }, ...extra });

/** Simula o fim de uma resposta numa conversa cujas chamadas tiveram esses tamanhos. */
function stop(home, contexts, { session = 's1', env = {}, tail = [] } = {}) {
  const transcript = path.join(home, `${session}.jsonl`);
  write(transcript, [...contexts.map((c) => call(c)), ...tail].join('\n') + '\n');
  const r = runScript('build/hook-filter.js', testEnv(home, env), JSON.stringify({ hook_event_name: 'Stop', session_id: session, transcript_path: transcript }));
  assert.deepEqual([r.status, r.err], [0, '']);
  return r.out ? JSON.parse(r.out) : null;
}

test('conversa longa: avisa o usuário, sem gastar tokens do agente', (t) => {
  const out = stop(tempHome(t), [60_000, 230_000]);
  assert.deepEqual(Object.keys(out), ['systemMessage']);
  for (const s of [/230 mil/, /\/clear/, /\/compact/, /\/autocompact 200k/]) assert.match(out.systemMessage, s);
});

test('conversa curta não recebe aviso', (t) => {
  assert.equal(stop(tempHome(t), [60_000, 190_000]), null);
});

test('avisa uma vez a cada 100 mil tokens, por conversa', (t) => {
  const home = tempHome(t);
  assert.ok(stop(home, [210_000]));
  assert.equal(stop(home, [210_000, 250_000]), null);
  assert.ok(stop(home, [220_000], { session: 's2' }));
  assert.equal(stop(home, [210_000, 260_000]), null);
  assert.ok(stop(home, [210_000, 305_000]));
});

test('depois de resumida, a conversa pode ser avisada de novo', (t) => {
  const home = tempHome(t);
  assert.ok(stop(home, [210_000]));
  assert.equal(stop(home, [210_000, 80_000]), null);
  assert.ok(stop(home, [210_000, 80_000, 215_000]));
});

test('ignora subagentes, linhas quebradas e linhas sem uso no fim do histórico', (t) => {
  const tail = [call(900_000, { isSidechain: true }), JSON.stringify({ type: 'user', message: { content: 'x'.repeat(50_000) } }), '{quebrada'];
  assert.equal(stop(tempHome(t), [60_000], { tail }), null);
  assert.match(stop(tempHome(t), [240_000], { tail }).systemMessage, /240 mil/);
});

test('COMPRESS_TOKEN_AUTO=off também desliga o aviso', (t) => {
  assert.equal(stop(tempHome(t), [230_000], { env: { COMPRESS_TOKEN_AUTO: 'off' } }), null);
});

test('o plugin registra o aviso no fim de cada resposta', () => {
  const { hooks } = readJson(path.join(ROOT, 'plugin', 'hooks', 'hooks.json'));
  assert.match(hooks.Stop[0].hooks[0].command, /dist\/hook\.cjs/);
});

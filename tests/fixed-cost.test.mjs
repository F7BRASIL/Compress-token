import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runScript, tempHome, testEnv, write } from './helpers.mjs';

/** Última chamada da conversa: é o tamanho atual do contexto, que é o que o aviso mede. */
const heavy = (size) =>
  JSON.stringify({ type: 'assistant', message: { id: `m${size}`, model: 'm', usage: { input_tokens: 10, cache_creation_input_tokens: size - 10, cache_read_input_tokens: 0, output_tokens: 5 }, content: [] } });
/** Chamada de ferramenta com uso pequeno: não pode ser a última, senão ela é que conta. */
const use = (name) =>
  JSON.stringify({ type: 'assistant', message: { id: `u${name}`, model: 'm', usage: { input_tokens: 10, cache_read_input_tokens: 0, output_tokens: 1 }, content: [{ type: 'tool_use', id: `${name}-1`, name, input: {} }] } });
/** Histórico dos últimos 30 dias de conversas, para saber o que ficou parado. */
const history = (home, names) => write(path.join(home, '.claude', 'projects', 'p', 'antiga.jsonl'), names.map(use).join('\n') + '\n');

/** Plugins ligados, como o Claude Code grava em settings.json. */
const plugins = (home, names) =>
  write(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: Object.fromEntries(names.map((n) => [`${n}@f7brasil`, true])) }));

function start(home, context, extra = {}) {
  const transcript = path.join(home, 's1.jsonl');
  // A última chamada é a que define o contexto atual medido pelo aviso.
  write(transcript, [use('Bash'), heavy(context)].join('\n') + '\n');
  const r = runScript('build/hook-filter.js', testEnv(home, extra), JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', source: 'startup', transcript_path: transcript }));
  assert.deepEqual([r.status, r.err], [0, '']);
  return r.out ? JSON.parse(r.out).systemMessage ?? null : null;
}

/** Só a parte do peso, sem a mensagem do resumo automático que aparece na primeira conversa. */
function weightOnly(msg) {
  return (msg ?? '')
    .split('\n')
    .filter((line) => !line.includes('resumidas sozinhas') && !line.includes('summarized automatically'))
    .join('\n') || null;
}

test('conversa pesada avisa quanto já veio carregado e quantas ferramentas seguem paradas', (t) => {
  const home = tempHome(t);
  plugins(home, ['compress-token', 'cartographer', 'frontend-design']);
  history(home, ['Bash', 'Read']);
  const msg = weightOnly(start(home, 62_000));
  assert.match(msg, /62 mil|62k/);
  assert.match(msg, /\/plugin/);
});

test('conversa leve não recebe aviso de peso', (t) => {
  const home = tempHome(t);
  plugins(home, ['cartographer']);
  assert.equal(weightOnly(start(home, 12_000)), null);
});

test('plugin usado no histórico não conta como parado', (t) => {
  const home = tempHome(t);
  plugins(home, ['cartographer']);
  // O histórico mostra o conector do cartographer sendo usado.
  history(home, ['mcp__plugin_cartographer_cartographer']);
  assert.equal(weightOnly(start(home, 62_000)), null);
});

test('conta só as ferramentas que nunca foram usadas no histórico', (t) => {
  const home = tempHome(t);
  plugins(home, ['usada', 'parada']);
  history(home, ['Bash', 'mcp__plugin_usada_usada']);
  const msg = weightOnly(start(home, 62_000));
  // Só "parada" ficou sem uso: o aviso cita ela e não cita a usada.
  assert.match(msg, /1 plugin/);
  assert.match(msg, /\(parada\)/);
  assert.doesNotMatch(msg, /usada/);
});

test('avisa uma vez por conversa, não a cada mensagem', (t) => {
  const home = tempHome(t);
  plugins(home, ['cartographer']);
  history(home, ['Bash']);
  const transcript = path.join(home, 's1.jsonl');
  write(transcript, [use('Bash'), heavy(62_000)].join('\n') + '\n');
  const run = () =>
    runScript('build/hook-filter.js', testEnv(home), JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', transcript_path: transcript })).out;
  assert.ok(weightOnly(JSON.parse(run()).systemMessage));
  assert.equal(run(), '');
});

test('COMPRESS_TOKEN_AUTO=off cala o aviso', (t) => {
  const home = tempHome(t);
  plugins(home, ['cartographer']);
  history(home, ['Bash']);
  assert.equal(weightOnly(start(home, 62_000, { COMPRESS_TOKEN_AUTO: 'off' })), null);
});

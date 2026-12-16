import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, runScript, tempHome, testEnv, write } from './helpers.mjs';

const assistant = (minutesAgo, context, { ttl = '1h', text = 'corrigi o login', ...extra } = {}) => ({
  type: 'assistant',
  timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  message: {
    id: `m${minutesAgo}-${context}`, model: 'm',
    content: [{ type: 'text', text }, { type: 'tool_use', name: 'Edit', input: { file_path: 'src/login.ts' } }],
    usage: { input_tokens: 10, cache_read_input_tokens: context - 20, cache_creation_input_tokens: 10, cache_creation: { [`ephemeral_${ttl}_input_tokens`]: 10 } },
  },
  ...extra,
});
const user = (text) => ({ type: 'user', message: { content: text } });

function send(home, prompt, rows, { session = 's1', cwd = '/projeto-a', env = {} } = {}) {
  const transcript = path.join(home, `${session}.jsonl`);
  if (rows) write(transcript, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const r = runScript('build/hook-filter.js', testEnv(home, { CLAUDE_CODE_ENTRYPOINT: 'cli', ...env }),
    JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, transcript_path: transcript, cwd, prompt }));
  assert.deepEqual([r.status, r.err], [0, '']);
  return r.out ? JSON.parse(r.out) : null;
}
const cold = [user('arruma o login'), assistant(130, 163_000)];

test('parada além do cache e grande: segura a mensagem e explica', (t) => {
  const out = send(tempHome(t), 'continua', cold);
  assert.equal(out.decision, 'block');
  for (const s of [/2h10/, /163 mil/, /retomar/, /continua/]) assert.match(out.reason, s);
});

test('enviar de novo passa', (t) => {
  const home = tempHome(t);
  assert.ok(send(home, 'continua', cold));
  assert.equal(send(home, 'continua'), null);
});

test('cache ainda quente passa; o prazo vem do histórico (1h ou 5min)', (t) => {
  assert.equal(send(tempHome(t), 'oi', [assistant(40, 163_000)]), null);
  assert.equal(send(tempHome(t), 'oi', [assistant(40, 163_000, { ttl: '5m' })]).decision, 'block');
});

test('conversa pequena passa', (t) => {
  assert.equal(send(tempHome(t), 'oi', [assistant(130, 90_000)]), null);
});

test('logo depois de um /compact não avisa', (t) => {
  assert.equal(send(tempHome(t), 'oi', [...cold, { type: 'system', subtype: 'compact_boundary' }]), null);
});

test('subagente não conta como tamanho da conversa', (t) => {
  assert.equal(send(tempHome(t), 'oi', [assistant(130, 50_000), assistant(130, 900_000, { isSidechain: true })]), null);
});

test('comandos, avisos do sistema e execuções automáticas passam', (t) => {
  const home = tempHome(t);
  assert.equal(send(home, '/compact', cold), null);
  assert.equal(send(home, '<task-notification>fim</task-notification>', cold), null);
  assert.equal(send(home, 'oi', cold, { env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } }), null);
});

test('COMPRESS_TOKEN_COLD=off e COMPRESS_TOKEN_AUTO=off desligam', (t) => {
  assert.equal(send(tempHome(t), 'oi', cold, { env: { COMPRESS_TOKEN_COLD: 'off' } }), null);
  assert.equal(send(tempHome(t), 'oi', cold, { env: { COMPRESS_TOKEN_AUTO: 'off' } }), null);
});

test('retomar numa conversa nova entrega o resumo e a mensagem que ficou', (t) => {
  const home = tempHome(t);
  assert.ok(send(home, 'agora faz o logout', cold));
  const out = send(home, 'retomar', null, { session: 'nova' });
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  for (const s of [/arruma o login/, /corrigi o login/, /src\/login\.ts/, /agora faz o logout/]) assert.match(out.hookSpecificOutput.additionalContext, s);
});

test('retomar não traz o resumo de outro projeto', (t) => {
  const home = tempHome(t);
  assert.ok(send(home, 'continua', cold));
  assert.equal(send(home, 'retomar', null, { session: 'nova', cwd: '/projeto-b' }), null);
});

test('retomar no meio de uma conversa que já andou não injeta nada', (t) => {
  const home = tempHome(t);
  assert.ok(send(home, 'continua', cold));
  assert.equal(send(home, 'retomar', [assistant(1, 30_000)], { session: 'outra' }), null);
});

test('em inglês a palavra é resume', (t) => {
  const home = tempHome(t), env = { COMPRESS_TOKEN_LANG: 'en' };
  assert.match(send(home, 'go on', cold, { env }).reason, /resume/);
  assert.ok(send(home, 'resume', null, { session: 'nova', env }));
});

test('histórico ilegível ou ausente passa', (t) => {
  const home = tempHome(t);
  assert.equal(send(home, 'oi', null), null);
  write(path.join(home, 's1.jsonl'), '{quebrado');
  assert.equal(send(home, 'oi', null), null);
});

test('o plugin registra o evento', async () => {
  const fs = await import('node:fs');
  const { hooks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin/hooks/hooks.json'), 'utf8'));
  assert.match(hooks.UserPromptSubmit[0].hooks[0].command, /dist\/hook\.cjs/);
});

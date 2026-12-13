import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runScript, tempHome, testEnv } from './helpers.mjs';
import { groupMatches } from '../build/searchCompressor.js';

const FILE = 'src/robots/bancos/portal.ts';
const hits = (file, n, sep = ':') => Array.from({ length: n }, (_, i) => `${file}${sep}${i + 10}${sep}  const v${i} = ${i};`).join('\n');
/** Desfaz o agrupamento: prova que nada se perdeu. */
function ungroup(text) {
  let file = null;
  return text.split('\n').flatMap((l) => {
    const head = /^▸ (.+)$/.exec(l);
    if (head) { file = head[1]; return []; }
    const m = /^(\d+)([:-])/.exec(l);
    return file && m ? [`${file}${m[2]}${l}`] : [l];
  }).join('\n');
}
function hook(home, payload) {
  const r = runScript('build/hook-filter.js', testEnv(home), JSON.stringify({ hook_event_name: 'PostToolUse', ...payload }));
  assert.deepEqual([r.status, r.err], [0, '']);
  return r.out ? JSON.parse(r.out).hookSpecificOutput.updatedToolOutput : null;
}

test('agrupa por arquivo sem perder nada', () => {
  const text = `${hits(FILE, 5)}\n${hits('src/db.ts', 4)}`;
  const out = groupMatches(text);
  assert.ok(out.startsWith(`▸ ${FILE}\n10:  const v0 = 0;\n`));
  assert.equal(out.split(FILE).length, 2);
  assert.equal(ungroup(out), text);
});

test('linhas de contexto e separadores continuam no lugar', () => {
  const text = `${FILE}-9-antes\n${FILE}:10:achado\n${FILE}-11-depois\n--\n${FILE}:30:outro\n${FILE}-31-fim`;
  const out = groupMatches(text);
  assert.match(out, /9-antes\n10:achado\n11-depois\n--\n/);
  assert.equal(ungroup(out.replace(/\n--\n(?!▸)/, '\n--\n')), text);
});

test('caminho do Windows é agrupado', () => {
  const text = hits('C:\\F7-Dev\\app\\src\\db.ts', 4);
  assert.equal(ungroup(groupMatches(text)), text);
  assert.ok(groupMatches(text).length < text.length);
});

test('não confunde datas, horários, endereços e texto com resultado de busca', () => {
  for (const line of [
    '2026-12-12 10:00:01 INFO ok',
    'app.log 2026-12-12 10:00 ok',
    '127.0.0.1:5432:conectado',
    'http://localhost:3000:aberto',
    'versao-1.5-2-final',
    'saida-v1.2-30-x',
  ]) {
    const text = Array(5).fill(line).join('\n');
    assert.equal(groupMatches(text), text, line);
  }
});

test('ocorrência única por arquivo fica como está', () => {
  const text = 'src/a.ts:1:x\nsrc/b.ts:2:y\nsrc/c.ts:3:z';
  assert.equal(groupMatches(text), text);
});

test('hook agrupa busca no terminal sem aviso nem cópia, porque nada se perde', (t) => {
  const home = tempHome(t);
  const text = hits(FILE, 40);
  const out = hook(home, { tool_name: 'Bash', tool_input: { command: 'grep -rn v src' }, tool_response: { stdout: text, stderr: '', interrupted: false } });
  assert.equal(ungroup(out.stdout), text);
  assert.equal(fs.existsSync(path.join(home, '.compress-token', 'outputs')), false);
});

test('hook agrupa a ferramenta Grep e mantém os outros campos', (t) => {
  const response = { mode: 'content', numFiles: 0, filenames: [], content: hits(FILE, 40), numLines: 40, totalLines: 40 };
  const out = hook(tempHome(t), { tool_name: 'Grep', tool_input: { pattern: 'v' }, tool_response: response });
  assert.equal(ungroup(out.content), response.content);
  assert.deepEqual({ ...out, content: '' }, { ...response, content: '' });
});

test('ganho pequeno não mexe na saída', (t) => {
  assert.equal(hook(tempHome(t), { tool_name: 'Grep', tool_input: {}, tool_response: { mode: 'content', content: hits('a.ts', 3) } }), null);
  assert.equal(hook(tempHome(t), { tool_name: 'Grep', tool_input: {}, tool_response: { mode: 'files_with_matches', filenames: ['a.ts'] } }), null);
});

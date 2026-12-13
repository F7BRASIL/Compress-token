import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempHome, testEnv, runScript, write, readJson } from './helpers.mjs';

const HOOK = 'build/hook-filter.js';
const time = (i) => new Date(Date.UTC(2026, 11, 12, 10, 0, 0) + i * 1000).toISOString();
const numbered = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');

function run(home, payload, extra) {
  const r = runScript(HOOK, testEnv(home, extra), JSON.stringify({ hook_event_name: 'PostToolUse', ...payload }));
  assert.equal(r.status, 0);
  assert.equal(r.err, '');
  return r.out ? JSON.parse(r.out).hookSpecificOutput : null;
}
const terminal = (stdout, { tool = 'Bash', command = 'comando', ...response } = {}) => ({
  tool_name: tool,
  tool_input: { command },
  tool_response: { stdout, stderr: '', interrupted: false, isImage: false, ...response },
});
const originalPath = (text) => /Original completo: (.+?)\]/.exec(text)[1];

for (const tool of ['Bash', 'PowerShell']) {
  test(`${tool}: log repetido chega comprimido e mantém o formato da resposta`, (t) => {
    const log = numbered(300, (i) => `${time(i)} ERROR connect ECONNREFUSED 127.0.0.1:5432`);
    const out = run(tempHome(t), terminal(log, { tool })).updatedToolOutput;
    assert.ok(out.stdout.length < log.length / 10);
    assert.match(out.stdout, /ECONNREFUSED/);
    assert.match(out.stdout, /x300 repetições/);
    assert.deepEqual({ ...out, stdout: '' }, { stdout: '', stderr: '', interrupted: false, isImage: false });
  });
}

test('a saída original fica guardada, idêntica, no caminho informado', (t) => {
  const log = numbered(300, (i) => `${time(i)} INFO ping`);
  const out = run(tempHome(t), terminal(log)).updatedToolOutput;
  assert.equal(fs.readFileSync(originalPath(out.stdout), 'utf8'), log);
});

test('a economia entra no relatório', (t) => {
  const home = tempHome(t);
  run(home, terminal(numbered(300, (i) => `${time(i)} INFO ping`)));
  const stats = readJson(path.join(home, '.compress-token-stats.json'));
  assert.equal(stats.totalRequests, 1);
  assert.ok(stats.totalSavedTokens > 1000);
});

test('código mostrado no terminal não é alterado', (t) => {
  const code = numbered(400, (i) => `  // passo ${i}\n  const v${i} = fn(${i});\n\n\n`);
  assert.equal(run(tempHome(t), terminal(code, { command: 'cat a.ts' })), null);
});

test('listas de ids, hashes e datas não são tratadas como repetição', (t) => {
  const home = tempHome(t);
  const hash = (i) => (i + 1).toString(16).padStart(40, 'abcdef0123');
  for (const list of [numbered(500, (i) => String(1234567 + i)), numbered(300, hash), numbered(400, time)]) {
    assert.equal(run(home, terminal(list)), null);
  }
});

test('tabelas, CSV e git log com data não são cortados', (t) => {
  const home = tempHome(t);
  const rows = [
    (i) => `${time(i)},cliente ${i},aprovado`,
    (i) => ` ${i} | ${time(i)} | cliente ${i}`,
    (i) => ` ${time(i)} | cliente ${i} | aprovado`,
    (i) => `${i}a1b2c3 ${time(i)} ajusta tela ${i}`,
  ];
  for (const row of rows) assert.equal(run(home, terminal(numbered(600, row))), null, row(1));
});

test('log com prefixo de processo (pm2, docker compose) também é cortado', (t) => {
  for (const prefix of ['0|simulador  | ', 'web-1  | ']) {
    const log = numbered(900, (i) => `${prefix}${time(i)} INFO pedido ${100000 + i} ok`);
    assert.match(run(tempHome(t), terminal(log)).updatedToolOutput.stdout, /linhas omitidas/);
  }
});

test('ids diferentes em linhas de log continuam visíveis', (t) => {
  const log = numbered(250, (i) => `${time(i)} INFO pedido ${100000 + i} recusado`);
  assert.equal(run(tempHome(t), terminal(log)), null);
});

test('log longo mantém início, fim, erros do meio e stack trace', (t) => {
  const lines = Array.from({ length: 2000 }, (_, i) => `${time(i)} INFO pedido ${100000 + i} ok`);
  lines[1000] = `${time(1000)} ERROR falha no pedido 101000\n    at salvar (src/pedido.ts:42:7)`;
  lines[1200] = '10.0.0.1 - - [12/Dec/2026:10:20:00 +0000] "GET /api HTTP/1.1" 502 157 "-" "curl"';
  const out = run(tempHome(t), terminal(lines.join('\n'))).updatedToolOutput.stdout;
  for (const s of ['pedido 100000 ok', 'pedido 101999 ok', 'falha no pedido 101000', 'src/pedido.ts:42:7', '" 502 157']) assert.ok(out.includes(s), s);
  assert.ok(!out.includes('pedido 100700 ok'));
  assert.match(out, /linhas omitidas, nenhuma com erro ou aviso detectado/);
});

test('barra de progresso fica só com o estado final', (t) => {
  const bar = numbered(400, (i) => `baixando ${i}`).replaceAll('\n', '\r') + '\r\x1b[32mpronto\x1b[0m\r\nfim\r\n';
  const out = run(tempHome(t), terminal(bar)).updatedToolOutput.stdout;
  assert.match(out, /^pronto$/m);
  assert.match(out, /^fim$/m);
  assert.ok(!out.includes('baixando 5'));
});

test('log UTF-16 do PowerShell lido como UTF-8 não perde texto', (t) => {
  const log = Buffer.from(numbered(200, (i) => `teste ${i} do banco passou`).replaceAll('\n', '\r\n'), 'utf16le').toString('utf8');
  assert.equal(run(tempHome(t), terminal(log)), null);
});

test('progresso apagado com espaços mantém o último texto visível', (t) => {
  const bar = numbered(400, (i) => `baixando ${i}`).replaceAll('\n', '\r') + '\r          \r\nfim';
  assert.match(run(tempHome(t), terminal(bar)).updatedToolOutput.stdout, /^baixando 399$/m);
});

test('stderr repetido também é comprimido', (t) => {
  const stderr = numbered(300, () => 'npm warn deprecated pacote@1.0.0 use outro');
  const out = run(tempHome(t), terminal('ok', { stderr })).updatedToolOutput;
  assert.equal(out.stdout, 'ok');
  assert.match(out.stderr, /x300 repetições/);
});

test('não mexe em saída curta, imagem ou consulta ao original guardado', (t) => {
  const home = tempHome(t);
  const log = numbered(300, (i) => `${time(i)} INFO ping`);
  assert.equal(run(home, terminal('a\na\na\na')), null);
  assert.equal(run(home, terminal(log, { isImage: true })), null);
  const saved = originalPath(run(home, terminal(log)).updatedToolOutput.stdout);
  assert.equal(run(home, terminal(log, { command: `cat "${saved}"` })), null);
});

test('saída que o Claude Code já guardou em arquivo não é mexida', (t) => {
  // Nesse caso o hook recebe o texto cortado e o agente vê só uma prévia.
  const home = tempHome(t);
  const log = numbered(300, (i) => `${time(i)} INFO ping`);
  assert.equal(run(home, terminal(log, { persistedOutputPath: '/tmp/x.txt', persistedOutputSize: 141017 })), null);
  assert.equal(fs.existsSync(path.join(home, '.compress-token-stats.json')), false);
});

test('COMPRESS_TOKEN_AUTO=off desliga a compressão', (t) => {
  const log = numbered(300, (i) => `${time(i)} INFO ping`);
  assert.equal(run(tempHome(t), terminal(log), { COMPRESS_TOKEN_AUTO: 'off' }), null);
});

test('se não der para guardar o original, a saída não é trocada', (t) => {
  const home = tempHome(t);
  write(path.join(home, '.compress-token'), 'arquivo no lugar da pasta');
  assert.equal(run(home, terminal(numbered(300, (i) => `${time(i)} INFO ping`))), null);
});

test('originais com mais de um dia são apagados; outros arquivos ficam', (t) => {
  const home = tempHome(t);
  const dir = path.join(home, '.compress-token', 'outputs');
  const old = path.join(dir, 'saida-1-abc.txt');
  const other = path.join(dir, 'minhas-notas.txt');
  for (const f of [old, other]) {
    write(f, 'x');
    fs.utimesSync(f, new Date('2020-01-01'), new Date('2020-01-01'));
  }
  run(home, terminal(numbered(300, (i) => `${time(i)} INFO ping`)));
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(other), true);
});

const read = (content, numLines, totalLines) => ({
  tool_name: 'Read',
  tool_input: { file_path: 'a.ts' },
  tool_response: { type: 'text', file: { filePath: 'a.ts', content, numLines, startLine: 1, totalLines } },
});

test('Read de arquivo grande inteiro sugere smart_read sem alterar o conteúdo', (t) => {
  const out = run(tempHome(t), read('const a = 1;\n'.repeat(3000), 3000, 3000));
  assert.match(out.additionalContext, /smart_read/);
  assert.equal(out.updatedToolOutput, undefined);
});

test('Read de trecho ou de arquivo pequeno não gera aviso', (t) => {
  const home = tempHome(t);
  assert.equal(run(home, read('const a = 1;\n'.repeat(3000), 3000, 9000)), null);
  assert.equal(run(home, read('const a = 1;\n'.repeat(300), 300, 300)), null);
});

test('entrada inválida não gera saída nem erro', (t) => {
  const r = runScript(HOOK, testEnv(tempHome(t)), 'isto não é json');
  assert.deepEqual(r, { status: 0, out: '', err: '' });
});

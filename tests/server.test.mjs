import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT, tempHome, testEnv, write } from './helpers.mjs';

async function connect(t) {
  const home = tempHome(t);
  const client = new Client({ name: 'teste', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'build', 'index.js')], env: testEnv(home) }));
  t.after(() => client.close());
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content[0].text, isError: r.isError === true };
  };
  const file = (name, text) => {
    write(path.join(home, name), text);
    return path.join(home, name);
  };
  return { client, call, file };
}

test('a lista de ferramentas ocupa pouco contexto', async (t) => {
  const { client } = await connect(t);
  const { tools } = await client.listTools();
  const tokens = Math.round(JSON.stringify(tools).length / 4);
  assert.ok(tokens < 900, `${tokens} tokens`);
  assert.ok(tools.every((x) => x.description));
});

test('compress_csv resume direto do arquivo', async (t) => {
  const { call, file } = await connect(t);
  const csv = 'id;valor\n' + Array.from({ length: 5000 }, (_, i) => `${i};${i * 2}`).join('\n');
  const { text } = await call('compress_csv', { filePath: file('a.csv', csv) });
  assert.match(text, /5\.000 linhas × 2 colunas/);
  assert.ok(text.length < 1000);
  assert.equal(text, (await call('compress_csv', { text: csv })).text);
});

test('compress_json lê o arquivo, mesmo salvo com BOM ou UTF-16 pelo Windows', async (t) => {
  const { call, file } = await connect(t);
  const json = JSON.stringify({ nome: 'ação', itens: Array.from({ length: 500 }, (_, i) => ({ i })) });
  const versions = [json, `﻿${json}`, Buffer.from(`﻿${json}`, 'utf16le')];
  for (const [i, body] of versions.entries()) {
    const { text, isError } = await call('compress_json', { filePath: file(`${i}.json`, body) });
    assert.equal(isError, false);
    assert.match(text, /ação/);
    assert.ok(text.length < 1000, text.length);
  }
});

test('arquivo que não é JSON não é despejado inteiro na conversa', async (t) => {
  const { call, file } = await connect(t);
  const { text, isError } = await call('compress_json', { filePath: file('a.jsonl', '{"a":1}\n'.repeat(5000)) });
  assert.equal(isError, true);
  assert.match(text, /JSON/);
  assert.ok(text.length < 500);
});

test('compress_context em arquivo de log omite o meio e mantém os erros', async (t) => {
  const { call, file } = await connect(t);
  const at = (i) => new Date(Date.UTC(2026, 11, 12) + i * 1000).toISOString();
  const log = Array.from({ length: 3000 }, (_, i) => `${at(i)} ${i === 1500 ? 'ERROR caiu o banco' : `INFO pedido ${i} ok`}`).join('\n');
  const { text } = await call('compress_context', { filePath: file('app.log', log) });
  assert.match(text, /ERROR caiu o banco/);
  assert.match(text, /linhas omitidas/);
  assert.ok(text.length < log.length / 5);
});

test('compress_stacktrace lê do arquivo', async (t) => {
  const { call, file } = await connect(t);
  const trace = 'Error: x\n    at minha (/app/src/a.ts:1:1)\n' + '    at lib (/app/node_modules/x/i.js:1:1)\n'.repeat(30);
  const { text } = await call('compress_stacktrace', { filePath: file('erro.txt', trace) });
  assert.match(text, /src\/a\.ts/);
});

test('sem texto nem arquivo, ou com arquivo que não existe, explica o erro', async (t) => {
  const { call } = await connect(t);
  for (const args of [{}, { filePath: 'nao-existe.csv' }]) {
    const { text, isError } = await call('compress_csv', args);
    assert.equal(isError, true);
    assert.match(text, /filePath|nao-existe/);
  }
});

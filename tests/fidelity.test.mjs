import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempHome, write } from './helpers.mjs';
import { smartRead } from '../build/contextManager.js';
import { compress } from '../build/compressor.js';

function read(t, name, text, ...args) {
  const file = path.join(tempHome(t), name);
  write(file, text);
  return smartRead(file, ...args).content;
}

test('slice devolve o trecho exato, com o número de cada linha', (t) => {
  const code = '// regra: nunca remover\nfunction a() {\n\n\n\n  // motivo  \n  return 1;\n}\n';
  assert.equal(read(t, 'a.js', code, 'slice', 2, 7), '[Linhas 2–7 de 8]\n2\tfunction a() {\n3\t\n4\t\n5\t\n6\t  // motivo  \n7\t  return 1;');
});

test('slice de log não junta linhas repetidas', (t) => {
  const log = Array(10).fill('2026-12-12 10:00:01 ERROR caiu').join('\n');
  assert.equal(read(t, 'a.log', log, 'slice', 1, 10).split('\n').length, 11);
});

test('slice além do fim do arquivo explica o que houve', (t) => {
  assert.match(read(t, 'a.js', 'a\nb\n', 'slice', 50, 60), /tem 2 linhas/);
});

test('compressão de texto não remove palavras que mudam o sentido', () => {
  for (const s of [
    'O banco aprova apenas clientes com renda.',
    'Pague somente depois da vistoria.',
    'O que isso quer dizer?',
    'Ligue com o objetivo de vender.',
    'A taxa é claramente menor, ou seja, compensa.',
  ]) assert.equal(compress(s, 'text'), s);
});

test('compressão de código não toca em strings que parecem comentário', () => {
  const code = "const a = ['src/**/*.ts', 'lib/**/*.js'];\nconst b = x /* unidade */ + y; /* fim */";
  assert.equal(compress(code, 'code'), code);
});

test('compressão de código remove comentários que ocupam a linha toda', () => {
  assert.equal(compress('/**\n * Doc.\n */\nfoo();\n  // nota\n  /* bloco */\nbar();', 'code').replace(/\n+/g, '\n'), 'foo();\nbar();');
});

test('modo full avisa quando o conteúdo não é o texto exato', (t) => {
  assert.match(read(t, 'a.js', '// nota\nfunction a() {}\n', 'full'), /^\[Versão comprimida.*slice/);
  assert.equal(read(t, 'b.js', 'function a() {}\n', 'full'), 'function a() {}');
});

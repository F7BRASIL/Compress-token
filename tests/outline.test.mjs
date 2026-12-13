import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, tempHome, write } from './helpers.mjs';
import { smartRead } from '../build/contextManager.js';

const body = (n, indent = '  ') => Array.from({ length: n }, (_, i) => `${indent}x += ${i};`).join('\n');
function outline(t, name, text) {
  const file = path.join(tempHome(t), name);
  write(file, text);
  return smartRead(file, 'outline');
}
/** Números de linha citados no outline. */
const listed = (r) => [...r.content.matchAll(/^(\d+): /gm)].map((m) => Number(m[1]));

test('mostra os tratadores registrados por chamada e os ramos dentro deles', () => {
  const r = smartRead(path.join(ROOT, 'src', 'index.ts'), 'outline');
  assert.match(r.content, /setRequestHandler\(CallToolRequestSchema/);
  for (const tool of ['smart_read', 'compress_image', 'cache_get', 'token_savings_report']) {
    assert.ok(r.content.includes(`if (name === '${tool}')`), tool);
  }
  assert.ok(r.savedTokens > 0);
});

test('mostra rotas, testes e objetos do nível principal', (t) => {
  const r = outline(t, 'a.js', [
    `app.get('/pedidos', async (req, res) => {\n${body(8)}\n});`,
    `describe('pagamento', () => {\n${body(8)}\n});`,
    `const config = {\n${body(8)}\n};`,
    `export default function iniciar() {\n${body(8)}\n}`,
  ].join('\n'));
  for (const s of ["app.get('/pedidos'", "describe('pagamento'", 'const config', 'export default function iniciar']) assert.ok(r.content.includes(s), s);
});

test('mostra métodos sem modificador e ignora if/for curtos', (t) => {
  const r = outline(t, 'a.ts', `class Pedido {\n  constructor(id) {\n${body(3, '    ')}\n  }\n  total(a, b): number {\n    if (a) {\n      b++;\n    }\n    for (const c of a) {\n      b++;\n    }\n  }\n}`);
  assert.match(r.content, /constructor\(id\)/);
  assert.match(r.content, /total\(a, b\)/);
  assert.doesNotMatch(r.content, /if \(a\)|for \(const/);
});

test('função gigante mostra os blocos internos', (t) => {
  const steps = Array.from({ length: 10 }, (_, i) => `  if (etapa === ${i}) {\n${body(30, '    ')}\n  }`).join('\n');
  const r = outline(t, 'a.js', `function rodar(etapa) {\n${steps}\n}`);
  for (let i = 0; i < 10; i++) assert.ok(r.content.includes(`etapa === ${i}`), String(i));
});

test('CSS e HTML têm outline', (t) => {
  const css = Array.from({ length: 30 }, (_, i) => `.card-${i} {\n  color: red;\n  margin: 0;\n  padding: 0;\n  top: 0;\n  left: 0;\n}`).join('\n');
  assert.match(outline(t, 'a.css', css).content, /\.card-29 \{/);
  const html = `<main>\n  <section id="precos">\n${'    <p>a</p>\n'.repeat(80)}  </section>\n  <form id="login">\n  </form>\n</main>`;
  const r = outline(t, 'a.html', html);
  assert.match(r.content, /section id="precos"/);
  assert.match(r.content, /form id="login"/);
});

test('linhas saem em ordem, sem repetir, e as muito longas são cortadas', (t) => {
  const r = outline(t, 'a.js', `function a() {\n${body(100)}\n}\nconst f = (x) => '${'y'.repeat(5000)}';\nfunction b() {\n${body(5)}\n}`);
  const lines = listed(r);
  assert.deepEqual(lines, [...new Set(lines)].sort((x, y) => x - y));
  assert.ok(r.content.length < 1000);
});

test('outline que mostra pouco avisa os trechos que faltam e não conta como economia', (t) => {
  const r = outline(t, 'dados.txt', `function unica() {\n}\n${'linha solta de dados\n'.repeat(400)}`);
  assert.match(r.content, /Outline parcial/);
  assert.match(r.content, /2–402/);
  assert.equal(r.savedTokens, 0);
});

test('outline vazio não conta como economia', (t) => {
  assert.equal(outline(t, 'a.txt', 'texto corrido\n'.repeat(50)).savedTokens, 0);
});

test('ler completo depois do outline entrega o conteúdo', (t) => {
  const file = path.join(tempHome(t), 'a.js');
  write(file, `function a() {\n${body(20)}\n}\n`);
  smartRead(file, 'outline');
  smartRead(file, 'slice', 1, 3);
  assert.match(smartRead(file, 'full').content, /x \+= 19/);
  assert.equal(smartRead(file, 'full').fromCache, true);
});

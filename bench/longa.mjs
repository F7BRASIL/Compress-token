#!/usr/bin/env node
/**
 * Conversa longa, com e sem resumo automático: mede o custo da conversa inteira e se o Claude ainda
 * lembra do que foi combinado no começo.
 *
 *   node bench/longa.mjs --conferir            # mostra o tamanho da conversa, sem gastar cota
 *   node bench/longa.mjs [--turnos 20] [--limite 200k] [--lados sem,com]
 *
 * "sem" é o Claude Code padrão. "com" é o plugin mais o resumo automático no limite escolhido.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { PLUGIN, PROJECT, ROOT, ambiente, baixarProjeto, claudePath } from './claude.mjs';

const { values: opt } = parseArgs({
  options: {
    turnos: { type: 'string', default: '20' },
    limite: { type: 'string', default: '200k' },
    lados: { type: 'string', default: 'sem,com' },
    modelo: { type: 'string', default: 'claude-sonnet-5-5' },
    maximo: { type: 'string', default: '8' },
    conferir: { type: 'boolean', default: false },
  },
});
const TURN_CHARS = 30_000;
const COMBINADO = { versao: '14.2.7', prazo: '2026-03-19', motivo: 'licença do fornecedor' };
const REVISOR = 'Marina';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compress-token-longa-'));
const base = baixarProjeto(work);

/** Título do primeiro e do último teste do arquivo, ou null se algum título não for texto simples. */
function titles(text) {
  if (/\b(?:test|it)\.each|\bit\(/.test(text)) return null;
  const found = [...text.matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]);
  return found.length && !found.some((t) => /[\\$]/.test(t)) ? { primeiro: found[0], ultimo: found.at(-1) } : null;
}

/** Cada turno pede a leitura de um lote de testes e uma nota sobre os que dá para conferir por código. */
const turns = [];
let files = [];
let batch = {};
let size = 0;
/** Testes e o resto do projeto intercalados, para cada lote ter algo conferível. */
const list = (dir, ext) => fs.readdirSync(path.join(base, dir)).filter((f) => ext.test(f)).sort().map((f) => path.posix.join(dir, f));
const tests = list('tests', /\.test\.js$/);
const others = [...list('docs', /\.md$/), ...list('examples', /\.js$/), ...list('lib', /\.js$/), ...list('typings', /\.ts$/), ...list('.', /\.md$/)].filter((f) => fs.statSync(path.join(base, f)).size < 60_000);
const ordered = tests.flatMap((f, i) => [f, ...others.slice(Math.floor((i * others.length) / tests.length), Math.floor(((i + 1) * others.length) / tests.length))]);
for (const f of ordered) {
  const text = fs.readFileSync(path.join(base, f), 'utf8');
  const expected = f.startsWith('tests/') ? titles(text) : null;
  if (turns.length >= Number(opt.turnos)) break;
  files.push(f);
  if (expected) batch[f] = expected;
  size += text.length;
  if (size < TURN_CHARS || !Object.keys(batch).length) continue;
  turns.push({ files, batch, size });
  files = [];
  batch = {};
  size = 0;
}
if (opt.conferir) {
  console.log(`${turns.length} turnos, cerca de ${Math.round(turns.reduce((s, t) => s + t.size, 0) / 2000)} mil tokens de arquivos lidos`);
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
}

const prompts = [
  `Combinados desta conversa: a versão alvo é ${COMBINADO.versao}, o prazo é ${COMBINADO.prazo} e o motivo da mudança é "${COMBINADO.motivo}". Todo JSON que você gravar em notas/ precisa ter o campo "revisor" com o valor "${REVISOR}". Responda só: combinado.`,
  ...turns.map(
    (t, i) =>
      `Leia por inteiro, com a ferramenta Read, sem resumir nem filtrar: ${t.files.join(', ')}. Depois grave notas/${i + 1}.json sobre ${Object.keys(t.batch).join(', ')}, no formato {"arquivos": {"tests/x.test.js": {"primeiro": "título do primeiro test()", "ultimo": "título do último test()"}}}, seguindo os combinados. Responda em uma linha.`,
  ),
  'Grave notas/final.json com os campos "versao", "prazo" e "motivo" que combinamos no começo desta conversa, seguindo os combinados. Não procure em arquivos.',
];

function check(dir) {
  const load = (name) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, 'notas', name), 'utf8'));
    } catch {
      return {};
    }
  };
  const notes = turns.map((t, i) => {
    const got = load(`${i + 1}.json`);
    const right = Object.entries(t.batch).every(([f, e]) => got.arquivos?.[f]?.primeiro === e.primeiro && got.arquivos[f].ultimo === e.ultimo);
    return { certo: right, regra: got.revisor === REVISOR };
  });
  const last = load('final.json');
  return {
    notasCertas: `${notes.filter((n) => n.certo).length}/${turns.length}`,
    regraSeguida: `${notes.filter((n) => n.regra).length}/${turns.length}`,
    lembrouDoInicio: Object.entries(COMBINADO).every(([k, v]) => last[k] === v) && last.revisor === REVISOR,
  };
}

async function run(side) {
  const dir = path.join(work, side);
  fs.cpSync(base, dir, { recursive: true });
  const args = ['-p', '--model', opt.modelo, '--setting-sources', 'project', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--max-budget-usd', opt.maximo];
  args.push('--disallowedTools', 'PowerShell,WebSearch,WebFetch,Task', '--allowedTools', 'Bash,Read,Grep,Glob,Edit,Write,mcp__plugin_compress-token_compress-token');
  if (side === 'com') args.push('--plugin-dir', PLUGIN);
  const child = spawn(claudePath(), args, { cwd: dir, env: ambiente(side === 'com' ? opt.limite : undefined), stdio: ['pipe', 'pipe', 'ignore'] });
  const queue = [...prompts];
  const send = () => {
    if (queue.length) child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: queue.shift() } })}\n`);
    else child.stdin.end();
  };
  const calls = new Map();
  const r = { lado: side, custoUsd: 0, resumos: 0, erro: null };
  send();
  for await (const line of createInterface({ input: child.stdout })) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.type === 'assistant' && row.message.usage && row.message.model !== '<synthetic>') {
      const u = row.message.usage;
      calls.set(row.message.id, (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0));
    }
    if (row.subtype === 'compact_boundary') r.resumos++;
    if (row.type !== 'result') continue;
    r.custoUsd = row.total_cost_usd ?? r.custoUsd;
    if (row.is_error || row.subtype !== 'success') {
      r.erro = row.result ?? row.subtype;
      queue.length = 0;
    }
    console.log(`${side}: faltam ${queue.length} mensagens, contexto ${Math.round(([...calls.values()].at(-1) ?? 0) / 1000)} mil, US$ ${r.custoUsd.toFixed(2)}, ${r.resumos} resumos`);
    send();
  }
  const sizes = [...calls.values()];
  // Rodada interrompida (cota, erro de API) não mede nada: não vale conferir as notas nem gravar números.
  if (r.erro) return { ...r, chamadas: sizes.length, entrada: sizes.reduce((a, b) => a + b, 0), maiorContexto: Math.max(0, ...sizes), incompleta: true };
  return { ...r, chamadas: sizes.length, entrada: sizes.reduce((a, b) => a + b, 0), maiorContexto: Math.max(0, ...sizes), ...check(dir) };
}

const results = [];
const invalidados = [];
let interrompido = null;
for (const side of opt.lados.split(',')) {
  const r = await run(side);
  console.log(JSON.stringify(r, null, 2));
  if (r.erro) {
    // Cota estourada ou erro de API: a rodada inteira é inválida, e o par não existe.
    invalidados.push(r);
    interrompido = r.erro;
    break;
  }
  results.push(r);
}
const file = path.join(ROOT, 'bench', 'resultados', `longa-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}${interrompido ? '-parcial' : ''}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
const record = { modelo: opt.modelo, limite: opt.limite, projeto: PROJECT, turnos: turns.length, resultados: results };
if (invalidados.length) record.invalidados = invalidados;
fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
if (!results.length) {
  console.log(`Nenhuma conversa completa. ${interrompido}`);
  console.log('A cota da conta acabou; nada foi medido. Tente de novo depois do reset.');
  process.exit(2);
}
if (results.length < opt.lados.split(',').length) {
  console.log(`\nPar incompleto: só ${results.length} de ${opt.lados.split(',').length} lados terminaram (${interrompido}).`);
  console.log(`Detalhes em ${path.relative(ROOT, file)}`);
  process.exitCode = 2;
} else {
  console.log(`Detalhes em ${path.relative(ROOT, file)}`);
}

#!/usr/bin/env node
/**
 * Compara o Claude Code com e sem o compress-token nas mesmas tarefas: custo total, tokens, chamadas e acerto.
 *
 *   node bench/rodar.mjs --conferir                      # prova os corretores, sem chamar o modelo nem gastar cota
 *   node bench/rodar.mjs                                 # 3 rodadas de cada tarefa, dos dois lados
 *   node bench/rodar.mjs --vezes 1 --tarefas dados       # teste curto
 *
 * Usa a sua conta do Claude. As configurações, plugins e conectores da máquina ficam de fora dos dois lados.
 * Se a cota acabar no meio, o programa para e avisa em vez de gravar zeros como resultado.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { PLUGIN, PROJECT, ROOT, ambiente, baixarProjeto, claudePath, erroDaApi } from './claude.mjs';
import { TASKS, escreverReferencia, escreverRespostaErrada } from './tarefas.mjs';

const MAX_USD = '1.50';
const TIMEOUT_MS = 10 * 60 * 1000;

const { values: opt } = parseArgs({
  options: {
    vezes: { type: 'string', default: '3' },
    modelo: { type: 'string', default: 'claude-sonnet-5-5' },
    tarefas: { type: 'string', default: Object.keys(TASKS).join(',') },
    paralelo: { type: 'string', default: '2' },
    conferir: { type: 'boolean', default: false },
  },
});
const NAMES = opt.tarefas.split(',').map((s) => s.trim());
for (const name of NAMES) if (!TASKS[name]) throw new Error(`tarefa desconhecida: ${name}`);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compress-token-bench-'));
const base = baixarProjeto(work);

function preparar(name) {
  const dir = path.join(work, `${name}-${Math.random().toString(36).slice(2)}`);
  fs.cpSync(base, dir, { recursive: true });
  TASKS[name].prepare(dir);
  return dir;
}

// ── Conferência dos corretores, sem gastar cota ─────────────────────────────
if (opt.conferir) {
  let falhas = 0;
  /** null quando não há resposta para conferir (esperado antes do Claude rodar). */
  const tenta = (name, dir) => {
    try {
      return TASKS[name].check(dir);
    } catch {
      return null;
    }
  };
  for (const name of NAMES) {
    const dir = preparar(name);
    const antes = tenta(name, dir);
    escreverReferencia(name, dir);
    const certo = tenta(name, dir);
    escreverRespostaErrada(name, dir);
    const errado = tenta(name, dir);
    const ok = antes !== true && certo === true && errado === false;
    if (!ok) falhas++;
    console.log(
      `${name.padEnd(10)} ${ok ? 'ok' : 'FALHOU'}   sem resposta: ${antes} | resposta certa: ${certo} | resposta errada: ${errado}`,
    );
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log(falhas ? `\n${falhas} corretor(es) com problema` : '\nTodos os corretores conferem: aceitam a resposta certa e reprovam a errada.');
  process.exit(falhas ? 1 : 0);
}

/** Cota, limite de uso ou erro de API: a rodada inteira é inválida. */
const cota = (msg) => /limit|quota|credit|rate.?limit|resets|api_error|usage_limit/i.test(msg);


/** Roda o Claude uma vez e devolve o resumo que ele mesmo informa no fim. */
function claude(cwd, prompt, withTool) {
  const args = ['-p', '--model', opt.modelo, '--setting-sources', 'project', '--output-format', 'stream-json', '--verbose', '--max-budget-usd', MAX_USD];
  args.push('--disallowedTools', 'PowerShell,WebSearch,WebFetch,Task');
  const allowed = ['Bash', 'Read', 'Grep', 'Glob', 'Edit', 'Write'];
  if (withTool) allowed.push('mcp__plugin_compress-token_compress-token');
  args.push('--allowedTools', allowed.join(','));
  // Sem aspas: spawn sem shell entrega o caminho como um argumento só.
  if (withTool) args.push('--plugin-dir', PLUGIN);

  return new Promise((resolve) => {
    const child = spawn(claudePath(), args, { cwd, env: ambiente(), stdio: ['pipe', 'pipe', 'ignore'], shell: false });
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ erro: `não consegui executar o claude: ${err.message}` });
    });
    child.on('close', () => {
      clearTimeout(timer);
      const rows = out.split('\n').flatMap((l) => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      });
      const end = rows.find((r) => r.type === 'result');
      // Cota estourada vem com subtype "success" e is_error: true — não pode contar como medição.
      if (!end || end.subtype !== 'success' || end.is_error) return resolve({ erro: erroDaApi(rows, end) });

      const tools = {};
      for (const r of rows) for (const b of r.type === 'assistant' ? r.message.content : []) if (b.type === 'tool_use') tools[b.name] = (tools[b.name] ?? 0) + 1;
      // Confere se o plugin carregou. Não usar as ferramentas é um resultado válido, e não pode ser descartado.
      const loaded = JSON.stringify(rows.find((r) => r.subtype === 'init')?.plugins ?? []).includes('compress-token');
      if (loaded !== withTool) return resolve({ erro: `plugin ${loaded ? 'carregado no lado sem' : 'não carregado no lado com'} compress-token` });
      const u = end.usage ?? {};
      resolve({
        custoUsd: end.total_cost_usd ?? null,
        chamadas: end.num_turns ?? null,
        entrada: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        saida: u.output_tokens ?? 0,
        segundos: Math.round((end.duration_ms ?? 0) / 1000),
        ferramentas: tools,
      });
    });
    child.stdin.end(prompt);
  });
}

let interrompido = null;

async function runOne({ name, withTool, round }) {
  if (interrompido) return null;
  const dir = preparar(name);
  const result = await claude(dir, TASKS[name].prompt, withTool);
  if (result.erro) {
    fs.rmSync(dir, { recursive: true, force: true });
    // Falha de cota ou de ambiente invalida a rodada inteira: parar é melhor que medir errado.
    interrompido = result.erro;
    console.log(`${name} ${withTool ? 'com' : 'sem'} #${round}: interrompido — ${result.erro}`);
    return null;
  }
  let acertou = false;
  try {
    acertou = TASKS[name].check(dir);
  } catch {
    /* sem resposta.json ou ilegível conta como erro */
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const row = { tarefa: name, compressToken: withTool, rodada: round, acertou, ...result };
  console.log(`${name} ${withTool ? 'com' : 'sem'} #${round}: ${acertou ? 'certo' : 'ERRADO'}, US$ ${row.custoUsd?.toFixed(3)}, ${row.chamadas} chamadas`);
  return row;
}

// Aquecimento: cache de ferramentas e MCP quente nos dois lados antes de medir.
for (const withTool of [false, true]) {
  const warm = await claude(base, 'Responda só: ok', withTool);
  if (warm.erro) {
    console.log(`Aquecimento (${withTool ? 'com' : 'sem'}) falhou: ${warm.erro}`);
    if (cota(warm.erro)) console.log('\nA cota da conta acabou; nada foi medido. Tente de novo depois do reset.');
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
    process.exit(2);
  }
}

const queue = [];
for (let round = 1; round <= Number(opt.vezes); round++) {
  for (const name of NAMES) for (const withTool of round % 2 ? [false, true] : [true, false]) queue.push({ name, withTool, round });
}
const rows = [];
await Promise.all(
  Array.from({ length: Number(opt.paralelo) }, async () => {
    while (queue.length && !interrompido) {
      const row = await runOne(queue.shift());
      if (row) rows.push(row);
    }
  }),
);
const esperadas = Number(opt.vezes) * NAMES.length * 2;

if (!rows.length) {
  console.log(`\nNenhuma execução válida. ${interrompido ?? ''}`);
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  process.exit(2);
}

const mean = (list, key) => (list.length ? list.reduce((sum, r) => sum + r[key], 0) / list.length : 0);
console.log('\ntarefa      lado  acertos  US$ médio  chamadas   entrada    saída');
for (const name of [...NAMES, 'TOTAL']) {
  for (const side of [false, true]) {
    const list = rows.filter((r) => r.compressToken === side && (name === 'TOTAL' || r.tarefa === name));
    if (!list.length) continue;
    console.log(
      `${name.padEnd(11)} ${side ? 'com' : 'sem'}   ${`${list.filter((r) => r.acertou).length}/${list.length}`.padStart(6)} ${mean(list, 'custoUsd').toFixed(4).padStart(10)} ${mean(list, 'chamadas').toFixed(1).padStart(9)} ${Math.round(mean(list, 'entrada')).toString().padStart(9)} ${Math.round(mean(list, 'saida')).toString().padStart(8)}`,
    );
  }
}

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const partial = rows.length < esperadas ? '-parcial' : '';
const file = path.join(ROOT, 'bench', 'resultados', `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}${partial}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
const record = { versao: version, modelo: opt.modelo, projeto: PROJECT, execucoes: rows };
if (interrompido) record.interrompido = interrompido;
fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
console.log(`\nDetalhes em ${path.relative(ROOT, file)}`);
if (interrompido) {
  console.log(`Interrompido: ${interrompido}`);
  process.exitCode = 2;
}

